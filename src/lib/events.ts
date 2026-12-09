import { supabase } from './supabase'
import type { EventRecord } from '../types/database'

/**
 * Data access for the `events` table and the `event-assets` Storage bucket.
 *
 * Keeping these calls in one module means the dashboard, the detail page and
 * the form modal all agree on table names, column payloads and Storage paths.
 * Row Level Security remains the real permission boundary: controllers can read
 * events but only admins can write them.
 */

const EVENTS_TABLE = 'events'
const TICKETS_TABLE = 'tickets'
const ASSETS_BUCKET = 'event-assets'

/** PostgREST caps a single response at 1000 rows; walk the table in pages. */
const TICKETS_PAGE_SIZE = 1000

/** Marker that separates the public bucket URL from the object path. */
const PUBLIC_ASSET_MARKER = `/storage/v1/object/public/${ASSETS_BUCKET}/`

export interface EventPayload {
  title: string
  event_date: string
  location: string
  /** Standard ticket price in Ariary (integer, >= 0). 0 means free. */
  ticket_price: number
  /** VIP ticket price in Ariary (integer, >= 0). 0 means free VIP entry. */
  vip_ticket_price: number
  logo_url: string | null
  banner_url: string | null
}

export interface TicketSummary {
  /** Total tickets generated for the event. */
  created: number
  /** Tickets already admitted at the entrance. */
  scanned: number
}

/** Returns every event, ordered by date (the dashboard re-sorts for display). */
export async function listEvents(): Promise<EventRecord[]> {
  const { data, error } = await supabase
    .from(EVENTS_TABLE)
    .select('*')
    .order('event_date', { ascending: true })

  if (error) {
    throw error
  }

  return (data ?? []) as EventRecord[]
}

/** Returns one event, or null when the id does not match any row. */
export async function getEventById(id: string): Promise<EventRecord | null> {
  const { data, error } = await supabase
    .from(EVENTS_TABLE)
    .select('*')
    .eq('id', id)
    .maybeSingle()

  if (error) {
    throw error
  }

  return (data as EventRecord | null) ?? null
}

export async function createEvent(
  payload: EventPayload,
  createdBy: string | null,
): Promise<EventRecord> {
  const { data, error } = await supabase
    .from(EVENTS_TABLE)
    .insert({ ...payload, created_by: createdBy })
    .select('*')
    .single()

  if (error) {
    throw error
  }

  return data as EventRecord
}

export async function updateEvent(
  id: string,
  payload: EventPayload,
): Promise<EventRecord> {
  const { data, error } = await supabase
    .from(EVENTS_TABLE)
    .update(payload)
    .eq('id', id)
    .select('*')
    .single()

  if (error) {
    throw error
  }

  return data as EventRecord
}

/** Deletes an event. Its tickets are removed by the ON DELETE CASCADE rule. */
export async function deleteEventById(id: string): Promise<void> {
  const { error } = await supabase.from(EVENTS_TABLE).delete().eq('id', id)

  if (error) {
    throw error
  }
}

/**
 * Aggregates ticket counts per event for the dashboard summary.
 *
 * Supabase's JS client cannot GROUP BY without an RPC or a view, so the ticket
 * rows are read in pages and counted client-side. Only two lightweight columns
 * are fetched, and the result is exact even beyond the 1000-row API cap.
 */
export async function fetchTicketSummaries(): Promise<
  Map<string, TicketSummary>
> {
  const summaries = new Map<string, TicketSummary>()
  let from = 0

  for (;;) {
    const { data, error } = await supabase
      .from(TICKETS_TABLE)
      .select('event_id, status')
      // A stable order keeps pages from overlapping between requests.
      .order('id', { ascending: true })
      .range(from, from + TICKETS_PAGE_SIZE - 1)

    if (error) {
      throw error
    }

    const rows = (data ?? []) as Array<{ event_id: string; status: string }>

    if (rows.length === 0) {
      break
    }

    for (const row of rows) {
      const summary = summaries.get(row.event_id) ?? {
        created: 0,
        scanned: 0,
      }

      summary.created += 1

      // `used` is the status set by the atomic scan_ticket RPC.
      if (row.status === 'used') {
        summary.scanned += 1
      }

      summaries.set(row.event_id, summary)
    }

    // Advance by the number of rows actually returned. This keeps pagination
    // correct even when a project lowers PostgREST's max-rows setting below
    // the requested page size.
    from += rows.length
  }

  return summaries
}

/**
 * Storage folder for an event's visuals. New events do not have an id yet, so
 * they get a temporary UUID folder; the public URLs stored in the row remain
 * valid regardless of the folder name.
 */
export function createEventAssetFolder(eventId: string | null): string {
  return `events/${eventId ?? createAssetId()}`
}

/** Maps an accepted MIME type to the file extension used in Storage. */
const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
}

function createAssetId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  // Fallback for older browsers: only needs to be unique enough for a folder.
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

/**
 * Uploads a logo or banner and returns its public URL.
 *
 * `upsert: false` is intentional: every upload gets a fresh UUID filename, so a
 * replaced image can never silently overwrite another event's asset.
 */
export async function uploadEventAsset(
  file: File,
  kind: 'logo' | 'banner',
  folder: string,
): Promise<string> {
  const extension = IMAGE_EXTENSIONS[file.type]

  if (!extension) {
    throw new Error(`Unsupported image type: ${file.type}`)
  }

  const path = `${folder}/${kind}-${createAssetId()}.${extension}`

  const { error } = await supabase.storage.from(ASSETS_BUCKET).upload(path, file, {
    cacheControl: '3600',
    contentType: file.type,
    upsert: false,
  })

  if (error) {
    throw error
  }

  const { data } = supabase.storage.from(ASSETS_BUCKET).getPublicUrl(path)

  return data.publicUrl
}

/** Extracts the Storage object path from a public bucket URL. */
function getAssetPath(publicUrl: string | null): string | null {
  if (!publicUrl) {
    return null
  }

  const markerIndex = publicUrl.indexOf(PUBLIC_ASSET_MARKER)

  if (markerIndex === -1) {
    return null
  }

  const rawPath = publicUrl
    .slice(markerIndex + PUBLIC_ASSET_MARKER.length)
    .split('?')[0]

  if (!rawPath) {
    return null
  }

  try {
    return decodeURIComponent(rawPath)
  } catch {
    return rawPath
  }
}

/**
 * Removes replaced, removed or orphaned images from Storage.
 *
 * Cleanup is best-effort: a missing file must never block saving an event or
 * deleting a row, so errors are swallowed on purpose.
 */
export async function deleteEventAssets(
  publicUrls: Array<string | null>,
): Promise<void> {
  const paths = Array.from(
    new Set(
      publicUrls
        .map(getAssetPath)
        .filter((path): path is string => path !== null),
    ),
  )

  if (paths.length === 0) {
    return
  }

  try {
    await supabase.storage.from(ASSETS_BUCKET).remove(paths)
  } catch {
    // Best effort only.
  }
}
