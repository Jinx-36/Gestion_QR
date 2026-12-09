// Supabase Edge Function: manage-users
//
// Organizer account management for PassCheck.
//
// Why an Edge Function instead of direct database calls?
// Creating, updating and deleting auth users requires the service-role key.
// That key must never reach the browser bundle, so every privileged operation
// runs here, on Supabase's servers. The function first proves that the caller
// is an authenticated administrator, then uses the service-role client.
//
// Deploy with:
//   supabase functions deploy manage-users
//
// Supabase injects SUPABASE_URL, SUPABASE_ANON_KEY and
// SUPABASE_SERVICE_ROLE_KEY automatically; no secret has to be set manually.

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'

type ProfileRole = 'admin' | 'controller'

interface ProfileRow {
  id: string
  full_name: string
  role: ProfileRole
  created_at: string
}

interface ManageUsersPayload {
  action?: unknown
  id?: unknown
  full_name?: unknown
  email?: unknown
  password?: unknown
  role?: unknown
}

// Supabase's JS client sends an `apikey` header and the JWT in
// `Authorization`. Allowing `*` for the origin is safe here because the
// function never relies on cookies: access is proven by the bearer token.
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const MIN_PASSWORD_LENGTH = 8
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** JSON response with the CORS headers required by the browser client. */
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  })
}

/** Every failure returns a French message the UI can display verbatim. */
function errorResponse(message: string, status: number): Response {
  return jsonResponse({ error: message }, status)
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function readRole(value: unknown): ProfileRole | null {
  return value === 'admin' || value === 'controller' ? value : null
}

/**
 * Supabase reports duplicate addresses with different wordings depending on
 * the version ("User already registered", "email_exists", ...).
 */
function isDuplicateEmailError(error: {
  message?: string
  code?: string
}): boolean {
  const message = (error.message ?? '').toLowerCase()

  return (
    error.code === 'email_exists' ||
    message.includes('already') ||
    message.includes('duplicate') ||
    message.includes('exists')
  )
}

/** Lists profiles and joins their email address from `auth.users`. */
async function handleList(adminClient: SupabaseClient): Promise<Response> {
  const { data: profileData, error: profileError } = await adminClient
    .from('profiles')
    .select('id, full_name, role, created_at')
    .order('created_at', { ascending: true })

  if (profileError) {
    console.error('list profiles failed', profileError)
    return errorResponse('Impossible de charger les comptes organisateurs.', 500)
  }

  // `auth.users` is the only place that stores the email address. PassCheck
  // has a small organizer team, so a single page of 1000 accounts is ample.
  const { data: authData, error: authError } =
    await adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 })

  if (authError) {
    console.error('list auth users failed', authError)
    return errorResponse(
      'Impossible de charger les adresses e-mail des comptes.',
      500,
    )
  }

  const emailById = new Map(
    authData.users.map(
      (user: { id: string; email?: string | null }) => [
        user.id,
        user.email ?? '',
      ],
    ),
  )

  const profiles = (profileData ?? []) as ProfileRow[]
  const users = profiles.map((profile) => ({
    id: profile.id,
    email: emailById.get(profile.id) ?? '',
    full_name: profile.full_name,
    role: profile.role,
    created_at: profile.created_at,
  }))

  return jsonResponse({ users })
}

/** Creates an auth user and guarantees its matching profile row. */
async function handleCreate(
  adminClient: SupabaseClient,
  payload: ManageUsersPayload,
): Promise<Response> {
  const fullName = readString(payload.full_name)
  const email = readString(payload.email).toLowerCase()
  const password = typeof payload.password === 'string' ? payload.password : ''
  const role = readRole(payload.role)

  if (!fullName) {
    return errorResponse('Le nom complet est requis.', 400)
  }

  if (!EMAIL_PATTERN.test(email)) {
    return errorResponse('Adresse e-mail invalide.', 400)
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    return errorResponse(
      `Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`,
      400,
    )
  }

  if (!role) {
    return errorResponse('Rôle invalide.', 400)
  }

  const { data: created, error: createError } =
    await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, role },
    })

  if (createError) {
    if (isDuplicateEmailError(createError)) {
      return errorResponse(
        'Un compte existe déjà avec cette adresse e-mail.',
        409,
      )
    }

    console.error('create user failed', createError)
    return errorResponse('La création du compte a échoué.', 400)
  }

  const userId = created.user?.id

  if (!userId) {
    return errorResponse('La création du compte a échoué.', 500)
  }

  // The `handle_new_user` trigger normally inserts the profile. The upsert
  // makes the full name and role authoritative even if the trigger is missing
  // or was customised on an older project.
  const { error: profileError } = await adminClient
    .from('profiles')
    .upsert({ id: userId, full_name: fullName, role }, { onConflict: 'id' })

  if (profileError) {
    console.error('upsert profile failed', profileError)

    // Do not leave an auth account that cannot be managed by the app.
    await adminClient.auth.admin.deleteUser(userId)

    return errorResponse(
      "Le profil de l'organisateur n'a pas pu être enregistré.",
      500,
    )
  }

  return jsonResponse(
    {
      user: {
        id: userId,
        email,
        full_name: fullName,
        role,
        created_at: created.user?.created_at ?? new Date().toISOString(),
      },
    },
    201,
  )
}

/** Updates the profile and the matching auth metadata. */
async function handleUpdate(
  adminClient: SupabaseClient,
  callerId: string,
  payload: ManageUsersPayload,
): Promise<Response> {
  const userId = readString(payload.id)
  const fullName = readString(payload.full_name)
  const role = readRole(payload.role)

  if (!userId) {
    return errorResponse('Compte introuvable.', 400)
  }

  if (!fullName) {
    return errorResponse('Le nom complet est requis.', 400)
  }

  if (!role) {
    return errorResponse('Rôle invalide.', 400)
  }

  const { data: targetData, error: targetError } = await adminClient
    .from('profiles')
    .select('id, role, created_at')
    .eq('id', userId)
    .maybeSingle()

  if (targetError) {
    console.error('load profile failed', targetError)
    return errorResponse('Impossible de charger ce compte.', 500)
  }

  if (!targetData) {
    return errorResponse('Ce compte est introuvable.', 404)
  }

  const target = targetData as Pick<ProfileRow, 'id' | 'role' | 'created_at'>

  // An administrator must never lose their own admin rights by accident.
  if (userId === callerId && role !== 'admin') {
    return errorResponse(
      'Vous ne pouvez pas retirer vos propres droits administrateur.',
      403,
    )
  }

  // Keep at least one administrator in the project, even when the target is
  // another account.
  if (target.role === 'admin' && role !== 'admin') {
    const { count, error: countError } = await adminClient
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'admin')

    if (countError) {
      console.error('count admins failed', countError)
      return errorResponse(
        'Impossible de vérifier les administrateurs restants.',
        500,
      )
    }

    if ((count ?? 0) <= 1) {
      return errorResponse(
        'Impossible de rétrograder le dernier administrateur.',
        400,
      )
    }
  }

  const { error: updateError } = await adminClient
    .from('profiles')
    .update({ full_name: fullName, role })
    .eq('id', userId)

  if (updateError) {
    console.error('update profile failed', updateError)
    return errorResponse("Le compte n'a pas pu être mis à jour.", 500)
  }

  // Keep the auth metadata aligned for future admin screens and sessions.
  // A metadata failure is logged but does not roll back the profile update.
  const { error: metadataError } = await adminClient.auth.admin.updateUserById(
    userId,
    { user_metadata: { full_name: fullName, role } },
  )

  if (metadataError) {
    console.error('update user metadata failed', metadataError)
  }

  const { data: authData } = await adminClient.auth.admin.getUserById(userId)

  return jsonResponse({
    user: {
      id: userId,
      email: authData.user?.email ?? '',
      full_name: fullName,
      role,
      created_at: target.created_at,
    },
  })
}

/** Deletes an auth user; the profile row cascades from the foreign key. */
async function handleDelete(
  adminClient: SupabaseClient,
  callerId: string,
  payload: ManageUsersPayload,
): Promise<Response> {
  const userId = readString(payload.id)

  if (!userId) {
    return errorResponse('Compte introuvable.', 400)
  }

  // Self-deletion would immediately lock the administrator out of the app.
  if (userId === callerId) {
    return errorResponse(
      'Vous ne pouvez pas supprimer votre propre compte.',
      403,
    )
  }

  const { data: target, error: targetError } = await adminClient
    .from('profiles')
    .select('id')
    .eq('id', userId)
    .maybeSingle()

  if (targetError) {
    console.error('load profile failed', targetError)
    return errorResponse('Impossible de charger ce compte.', 500)
  }

  if (!target) {
    return errorResponse('Ce compte est introuvable.', 404)
  }

  const { error: deleteError } = await adminClient.auth.admin.deleteUser(userId)

  if (deleteError) {
    console.error('delete user failed', deleteError)
    return errorResponse('La suppression du compte a échoué.', 500)
  }

  return jsonResponse({ deleted: true, id: userId })
}

Deno.serve(async (request: Request) => {
  // Browsers preflight the POST because it carries an Authorization header.
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS })
  }

  if (request.method !== 'POST') {
    return errorResponse('Méthode non autorisée.', 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return errorResponse(
      "Le service de gestion des comptes n'est pas configuré correctement.",
      500,
    )
  }

  const authHeader = request.headers.get('Authorization') ?? ''
  const accessToken = authHeader.replace(/^Bearer\s+/i, '').trim()

  if (!accessToken) {
    return errorResponse('Authentification requise.', 401)
  }

  // The anon client is only used to verify the JWT. It has no admin power.
  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: authData, error: authError } =
    await authClient.auth.getUser(accessToken)

  if (authError || !authData.user) {
    return errorResponse(
      'Votre session est invalide ou a expiré. Reconnectez-vous.',
      401,
    )
  }

  // Every privileged operation below runs with the service-role key. RLS is
  // bypassed on purpose, so the role check above must happen first.
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const { data: callerProfile, error: callerError } = await adminClient
    .from('profiles')
    .select('role')
    .eq('id', authData.user.id)
    .maybeSingle()

  if (callerError) {
    console.error('load caller profile failed', callerError)
    return errorResponse("Impossible de vérifier vos droits d'accès.", 500)
  }

  if (callerProfile?.role !== 'admin') {
    return errorResponse('Accès réservé aux administrateurs.', 403)
  }

  let payload: ManageUsersPayload

  try {
    payload = (await request.json()) as ManageUsersPayload
  } catch {
    return errorResponse('Requête invalide.', 400)
  }

  const action = readString(payload.action)
  const callerId = authData.user.id

  try {
    switch (action) {
      case 'list':
        return await handleList(adminClient)
      case 'create':
        return await handleCreate(adminClient, payload)
      case 'update':
        return await handleUpdate(adminClient, callerId, payload)
      case 'delete':
        return await handleDelete(adminClient, callerId, payload)
      default:
        return errorResponse('Action inconnue.', 400)
    }
  } catch (error) {
    console.error('manage-users failed', error)
    return errorResponse(
      'Le service de gestion des comptes a rencontré une erreur inattendue.',
      500,
    )
  }
})
