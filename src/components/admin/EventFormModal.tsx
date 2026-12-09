import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { CircleAlert, ImagePlus, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { useAuth } from '../../context/AuthContext'
import {
  createEvent,
  createEventAssetFolder,
  deleteEventAssets,
  updateEvent,
  uploadEventAsset,
  type EventPayload,
} from '../../lib/events'
import {
  parseDateTimeInputValue,
  toDateTimeInputValue,
} from '../../lib/dateTime'
import { formatAriary } from '../../lib/currency'
import type { EventRecord } from '../../types/database'

const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']
const MAX_IMAGE_BYTES = 5 * 1024 * 1024

const INPUT_CLASS =
  'mt-1.5 h-10 w-full rounded-md border bg-white px-3 text-sm text-ink placeholder:text-stone-400 focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-canvas'

type ImageKind = 'logo' | 'banner'

interface FieldErrors {
  title?: string
  eventDate?: string
  location?: string
  standardPrice?: string
  vipPrice?: string
  logo?: string
  banner?: string
}

interface EventFormModalProps {
  /** Event being edited, or null when creating a new one. */
  event: EventRecord | null
  onClose: () => void
  onSaved: (event: EventRecord, mode: 'created' | 'updated') => void
}

/** Client-side validation mirroring the bucket's MIME and 5 MB limits. */
function validateImageFile(file: File): string | null {
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
    return 'Format non pris en charge. Utilisez un fichier PNG, JPEG ou WebP.'
  }

  if (file.size > MAX_IMAGE_BYTES) {
    return 'Cette image dépasse 5 Mo. Choisissez un fichier plus léger.'
  }

  return null
}

/**
 * Parses an Ariary price input.
 *
 * Only whole numbers are accepted because the database columns are integers
 * and Ariary has no subunit in practice. Empty or malformed values return null
 * so the form can show a French validation message.
 */
function parsePrice(value: string): number | null {
  const trimmed = value.trim()

  if (!/^\d+$/.test(trimmed)) {
    return null
  }

  const parsed = Number(trimmed)

  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return null
  }

  return parsed
}

interface PriceFieldProps {
  id: string
  name: string
  label: string
  value: string
  error?: string
  helper: string
  disabled: boolean
  onChange: (value: string) => void
}

/** Ariary integer input with its French validation and live price preview. */
function PriceField({
  id,
  name,
  label,
  value,
  error,
  helper,
  disabled,
  onChange,
}: PriceFieldProps) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-stone-700">
        {label}
      </label>
      <input
        id={id}
        name={name}
        type="number"
        inputMode="numeric"
        min={0}
        step={1}
        required
        value={value}
        disabled={disabled}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : `${id}-help`}
        onChange={(changeEvent) => onChange(changeEvent.target.value)}
        placeholder="0"
        className={`${INPUT_CLASS} font-mono tabular-nums ${
          error
            ? 'border-red-300 focus:border-red-600 focus:ring-red-600/20'
            : 'border-stone-300 focus:border-accent focus:ring-accent/20'
        }`}
      />
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-sm text-red-700">
          {error}
        </p>
      ) : (
        <p id={`${id}-help`} className="mt-1.5 text-xs leading-5 text-stone-500">
          {helper}
        </p>
      )}
    </div>
  )
}

/**
 * Creates a local preview URL for a selected file and revokes it when the file
 * changes or the modal closes. Remote URLs stored in Supabase are left as-is.
 */
function useObjectUrl(file: File | null): string | null {
  const [objectUrl, setObjectUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!file) {
      setObjectUrl(null)
      return
    }

    const nextUrl = URL.createObjectURL(file)
    setObjectUrl(nextUrl)

    return () => URL.revokeObjectURL(nextUrl)
  }, [file])

  return objectUrl
}

interface ImageFieldProps {
  id: string
  label: string
  addLabel: string
  previewUrl: string | null
  previewClassName: string
  fileName: string | null
  error?: string
  disabled: boolean
  onSelect: (file: File) => void
  onClear: () => void
}

/** Upload control with an inline preview, replace and remove actions. */
function ImageField({
  id,
  label,
  addLabel,
  previewUrl,
  previewClassName,
  fileName,
  error,
  disabled,
  onSelect,
  onClear,
}: ImageFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  function openFilePicker() {
    inputRef.current?.click()
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]

    // Reset the input so picking the same file again still fires onChange.
    event.target.value = ''

    if (file) {
      onSelect(file)
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-stone-700">{label}</span>
        <span className="text-xs text-stone-500">Optionnel</span>
      </div>

      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={ACCEPTED_IMAGE_TYPES.join(',')}
        onChange={handleChange}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
      />

      {previewUrl ? (
        <div className="mt-1.5 rounded-md border border-line bg-canvas p-2">
          <img
            src={previewUrl}
            alt={`Aperçu : ${label.toLowerCase()}`}
            className={`w-full rounded border border-line bg-white object-contain ${previewClassName}`}
          />

          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openFilePicker}
              disabled={disabled}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 text-xs font-medium text-stone-700 transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw
                aria-hidden="true"
                className="h-4 w-4"
                strokeWidth={1.75}
              />
              Remplacer
            </button>

            <button
              type="button"
              onClick={onClear}
              disabled={disabled}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Trash2
                aria-hidden="true"
                className="h-4 w-4"
                strokeWidth={1.75}
              />
              Retirer
            </button>

            {fileName ? (
              <span className="min-w-0 flex-1 truncate text-xs text-stone-500">
                {fileName}
              </span>
            ) : null}
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={openFilePicker}
          disabled={disabled}
          className="mt-1.5 flex w-full flex-col items-center justify-center gap-1 rounded-md border border-dashed border-stone-300 bg-canvas px-4 py-6 text-center transition-colors hover:border-stone-400 hover:bg-surface disabled:cursor-not-allowed disabled:opacity-60"
        >
          <ImagePlus
            aria-hidden="true"
            className="h-5 w-5 text-stone-500"
            strokeWidth={1.75}
          />
          <span className="text-sm font-medium text-stone-700">{addLabel}</span>
          <span className="text-xs text-stone-500">
            PNG, JPEG ou WebP, 5 Mo max
          </span>
        </button>
      )}

      {error ? (
        <p className="mt-1.5 text-sm text-red-700">{error}</p>
      ) : null}
    </div>
  )
}

/**
 * Create/edit dialog for an event, including its optional logo and banner.
 *
 * Files are only uploaded when the form is submitted, so cancelling never
 * leaves orphaned images in Storage. If the row write fails, the freshly
 * uploaded files are removed again. Replaced or removed images are deleted
 * only after the row points to the new URLs.
 */
export function EventFormModal({
  event,
  onClose,
  onSaved,
}: EventFormModalProps) {
  const { profile } = useAuth()
  const isEditing = event !== null

  const [title, setTitle] = useState(event?.title ?? '')
  const [eventDate, setEventDate] = useState(() =>
    event ? toDateTimeInputValue(event.event_date) : '',
  )
  const [location, setLocation] = useState(event?.location ?? '')
  const [standardPrice, setStandardPrice] = useState(() =>
    String(event?.ticket_price ?? 0),
  )
  const [vipPrice, setVipPrice] = useState(() =>
    String(event?.vip_ticket_price ?? 0),
  )

  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [bannerFile, setBannerFile] = useState<File | null>(null)
  const [logoRemoved, setLogoRemoved] = useState(false)
  const [bannerRemoved, setBannerRemoved] = useState(false)

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  // A ref blocks a rapid double submit before React re-renders the disabled
  // button, which would otherwise create the event twice.
  const isSavingRef = useRef(false)

  const logoObjectUrl = useObjectUrl(logoFile)
  const bannerObjectUrl = useObjectUrl(bannerFile)

  const logoPreviewUrl = logoFile
    ? logoObjectUrl
    : logoRemoved
      ? null
      : (event?.logo_url ?? null)

  const bannerPreviewUrl = bannerFile
    ? bannerObjectUrl
    : bannerRemoved
      ? null
      : (event?.banner_url ?? null)

  const logoFileName = logoFile
    ? logoFile.name
    : event?.logo_url && !logoRemoved
      ? 'Image actuelle'
      : null

  const bannerFileName = bannerFile
    ? bannerFile.name
    : event?.banner_url && !bannerRemoved
      ? 'Image actuelle'
      : null

  const parsedStandardPrice = parsePrice(standardPrice)
  const parsedVipPrice = parsePrice(vipPrice)

  function clearFieldError(field: keyof FieldErrors) {
    setFieldErrors((current) =>
      current[field] ? { ...current, [field]: undefined } : current,
    )
  }

  function handleSelectImage(kind: ImageKind, file: File) {
    const validationError = validateImageFile(file)

    setFieldErrors((current) => ({
      ...current,
      [kind]: validationError ?? undefined,
    }))

    if (validationError) {
      return
    }

    if (kind === 'logo') {
      setLogoFile(file)
    } else {
      setBannerFile(file)
    }
  }

  function handleClearImage(kind: ImageKind) {
    if (kind === 'logo') {
      if (logoFile) {
        setLogoFile(null)
      } else {
        setLogoRemoved(true)
      }
      clearFieldError('logo')
      return
    }

    if (bannerFile) {
      setBannerFile(null)
    } else {
      setBannerRemoved(true)
    }
    clearFieldError('banner')
  }

  async function handleSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()

    if (isSavingRef.current) {
      return
    }

    setSubmitError(null)

    const trimmedTitle = title.trim()
    const trimmedLocation = location.trim()
    const isoDate = parseDateTimeInputValue(eventDate)
    const standard = parsePrice(standardPrice)
    const vip = parsePrice(vipPrice)

    const nextErrors: FieldErrors = {}

    if (!trimmedTitle) {
      nextErrors.title = "Renseignez le titre de l'événement."
    }
    if (!isoDate) {
      nextErrors.eventDate = 'Choisissez une date et une heure.'
    }
    if (!trimmedLocation) {
      nextErrors.location = "Renseignez le lieu de l'événement."
    }
    if (standard === null) {
      nextErrors.standardPrice =
        'Saisissez un prix Standard entier en Ariary, supérieur ou égal à 0.'
    }
    if (vip === null) {
      nextErrors.vipPrice =
        'Saisissez un prix VIP entier en Ariary, supérieur ou égal à 0.'
    }
    if (logoFile) {
      const logoError = validateImageFile(logoFile)
      if (logoError) nextErrors.logo = logoError
    }
    if (bannerFile) {
      const bannerError = validateImageFile(bannerFile)
      if (bannerError) nextErrors.banner = bannerError
    }

    setFieldErrors(nextErrors)

    if (
      Object.keys(nextErrors).length > 0 ||
      !isoDate ||
      standard === null ||
      vip === null
    ) {
      return
    }

    isSavingRef.current = true
    setIsSaving(true)

    const uploadedUrls: string[] = []
    const assetsToDelete: string[] = []
    let stage: 'upload' | 'save' = 'upload'
    let savedEvent: EventRecord | null = null

    try {
      const folder = createEventAssetFolder(event?.id ?? null)
      let logoUrl = event?.logo_url ?? null
      let bannerUrl = event?.banner_url ?? null

      if (logoFile) {
        logoUrl = await uploadEventAsset(logoFile, 'logo', folder)
        uploadedUrls.push(logoUrl)

        if (event?.logo_url) {
          assetsToDelete.push(event.logo_url)
        }
      } else if (logoRemoved) {
        if (logoUrl) assetsToDelete.push(logoUrl)
        logoUrl = null
      }

      if (bannerFile) {
        bannerUrl = await uploadEventAsset(bannerFile, 'banner', folder)
        uploadedUrls.push(bannerUrl)

        if (event?.banner_url) {
          assetsToDelete.push(event.banner_url)
        }
      } else if (bannerRemoved) {
        if (bannerUrl) assetsToDelete.push(bannerUrl)
        bannerUrl = null
      }

      const payload: EventPayload = {
        title: trimmedTitle,
        event_date: isoDate,
        location: trimmedLocation,
        ticket_price: standard,
        vip_ticket_price: vip,
        logo_url: logoUrl,
        banner_url: bannerUrl,
      }

      stage = 'save'

      savedEvent = event
        ? await updateEvent(event.id, payload)
        : await createEvent(payload, profile?.id ?? null)
    } catch {
      // A failed save must not leave the new files behind.
      if (uploadedUrls.length > 0) {
        void deleteEventAssets(uploadedUrls)
      }

      setSubmitError(
        stage === 'upload'
          ? "Le téléversement de l'image a échoué. Vérifiez votre connexion, puis réessayez."
          : "L'événement n'a pas pu être enregistré. Vérifiez votre connexion, puis réessayez.",
      )
    } finally {
      isSavingRef.current = false
      setIsSaving(false)
    }

    if (!savedEvent) {
      return
    }

    // The row now references the new URLs, so the old files are safe to remove.
    if (assetsToDelete.length > 0) {
      void deleteEventAssets(assetsToDelete)
    }

    onSaved(savedEvent, isEditing ? 'updated' : 'created')
  }

  return (
    <Modal
      title={isEditing ? "Modifier l'événement" : 'Nouvel événement'}
      description="Ces informations apparaîtront sur les billets imprimés."
      size="lg"
      closeDisabled={isSaving}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <div>
          <label
            htmlFor="event-title"
            className="block text-sm font-medium text-stone-700"
          >
            Titre de l'événement
          </label>
          <input
            id="event-title"
            name="title"
            type="text"
            required
            maxLength={120}
            autoComplete="off"
            data-autofocus
            value={title}
            disabled={isSaving}
            aria-invalid={Boolean(fieldErrors.title)}
            aria-describedby={
              fieldErrors.title ? 'event-title-error' : undefined
            }
            onChange={(changeEvent) => {
              setTitle(changeEvent.target.value)
              clearFieldError('title')
            }}
            placeholder="Soirée de gala, conférence, concert..."
            className={`${INPUT_CLASS} ${
              fieldErrors.title
                ? 'border-red-300 focus:border-red-600 focus:ring-red-600/20'
                : 'border-stone-300 focus:border-accent focus:ring-accent/20'
            }`}
          />
          {fieldErrors.title ? (
            <p id="event-title-error" className="mt-1.5 text-sm text-red-700">
              {fieldErrors.title}
            </p>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="event-date"
              className="block text-sm font-medium text-stone-700"
            >
              Date et heure
            </label>
            <input
              id="event-date"
              name="event_date"
              type="datetime-local"
              required
              value={eventDate}
              disabled={isSaving}
              aria-invalid={Boolean(fieldErrors.eventDate)}
              aria-describedby={
                fieldErrors.eventDate ? 'event-date-error' : undefined
              }
              onChange={(changeEvent) => {
                setEventDate(changeEvent.target.value)
                clearFieldError('eventDate')
              }}
              className={`${INPUT_CLASS} ${
                fieldErrors.eventDate
                  ? 'border-red-300 focus:border-red-600 focus:ring-red-600/20'
                  : 'border-stone-300 focus:border-accent focus:ring-accent/20'
              }`}
            />
            {fieldErrors.eventDate ? (
              <p id="event-date-error" className="mt-1.5 text-sm text-red-700">
                {fieldErrors.eventDate}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="event-location"
              className="block text-sm font-medium text-stone-700"
            >
              Lieu
            </label>
            <input
              id="event-location"
              name="location"
              type="text"
              required
              maxLength={160}
              autoComplete="off"
              value={location}
              disabled={isSaving}
              aria-invalid={Boolean(fieldErrors.location)}
              aria-describedby={
                fieldErrors.location ? 'event-location-error' : undefined
              }
              onChange={(changeEvent) => {
                setLocation(changeEvent.target.value)
                clearFieldError('location')
              }}
              placeholder="Adresse ou nom du lieu"
              className={`${INPUT_CLASS} ${
                fieldErrors.location
                  ? 'border-red-300 focus:border-red-600 focus:ring-red-600/20'
                  : 'border-stone-300 focus:border-accent focus:ring-accent/20'
              }`}
            />
            {fieldErrors.location ? (
              <p
                id="event-location-error"
                className="mt-1.5 text-sm text-red-700"
              >
                {fieldErrors.location}
              </p>
            ) : null}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <PriceField
            id="event-standard-price"
            name="ticket_price"
            label="Prix du billet Standard (Ar)"
            value={standardPrice}
            error={fieldErrors.standardPrice}
            helper={
              parsedStandardPrice === null
                ? 'Entier supérieur ou égal à 0.'
                : parsedStandardPrice === 0
                  ? 'Entrée Standard gratuite : les recettes Standard resteront à 0.'
                  : `Soit ${formatAriary(parsedStandardPrice)} par billet Standard.`
            }
            disabled={isSaving}
            onChange={(value) => {
              setStandardPrice(value)
              clearFieldError('standardPrice')
            }}
          />

          <PriceField
            id="event-vip-price"
            name="vip_ticket_price"
            label="Prix du billet VIP (Ar)"
            value={vipPrice}
            error={fieldErrors.vipPrice}
            helper={
              parsedVipPrice === null
                ? 'Entier supérieur ou égal à 0.'
                : parsedVipPrice === 0
                  ? 'Entrée VIP gratuite : les recettes VIP resteront à 0.'
                  : `Soit ${formatAriary(parsedVipPrice)} par billet VIP.`
            }
            disabled={isSaving}
            onChange={(value) => {
              setVipPrice(value)
              clearFieldError('vipPrice')
            }}
          />
        </div>

        <fieldset className="rounded-md border border-line p-4">
          <legend className="px-1 text-sm font-medium text-stone-700">
            Visuels de l'événement
          </legend>
          <p className="mb-4 text-xs leading-5 text-stone-500">
            Le logo et la bannière sont optionnels et n'apparaissent que s'ils
            sont ajoutés.
          </p>

          <div className="grid gap-5 sm:grid-cols-2">
            <ImageField
              id="event-logo"
              label="Logo"
              addLabel="Ajouter un logo"
              previewUrl={logoPreviewUrl}
              previewClassName="h-24"
              fileName={logoFileName}
              error={fieldErrors.logo}
              disabled={isSaving}
              onSelect={(file) => handleSelectImage('logo', file)}
              onClear={() => handleClearImage('logo')}
            />

            <ImageField
              id="event-banner"
              label="Visuel / Bannière"
              addLabel="Ajouter une bannière"
              previewUrl={bannerPreviewUrl}
              previewClassName="h-24"
              fileName={bannerFileName}
              error={fieldErrors.banner}
              disabled={isSaving}
              onSelect={(file) => handleSelectImage('banner', file)}
              onClear={() => handleClearImage('banner')}
            />
          </div>
        </fieldset>

        {submitError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
          >
            <CircleAlert
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0"
              strokeWidth={1.75}
            />
            <p>{submitError}</p>
          </div>
        ) : null}

        <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="inline-flex h-10 items-center justify-center rounded-md border border-stone-300 bg-white px-4 text-sm font-medium text-stone-700 transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-60"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={isSaving}
            aria-busy={isSaving}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-ink px-4 text-sm font-medium text-white transition-colors hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-700"
          >
            {isSaving ? (
              <Loader2
                aria-hidden="true"
                className="h-4 w-4 animate-spin"
                strokeWidth={1.75}
              />
            ) : null}
            {isSaving
              ? 'Enregistrement...'
              : isEditing
                ? 'Enregistrer les modifications'
                : "Créer l'événement"}
          </button>
        </div>
      </form>
    </Modal>
  )
}
