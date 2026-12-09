import { useEffect, useRef, useState } from 'react'
import { CameraOff, Loader2, ShieldAlert } from 'lucide-react'
import {
  Html5Qrcode,
  Html5QrcodeScannerState,
  Html5QrcodeSupportedFormats,
} from 'html5-qrcode'

/** Ignore detections for 2 seconds after a successful read. */
const SCAN_COOLDOWN_MS = 2000

/** A 4:3-ish minimum keeps the card stable before the first video frame. */
const VIEWFINDER_MIN_HEIGHT = 300

const HTTPS_MESSAGE =
  'La caméra nécessite une connexion sécurisée (HTTPS). Ouvrez cette page en HTTPS pour scanner les billets.'

const GENERIC_CAMERA_MESSAGE =
  "Impossible d'ouvrir la caméra. Vérifiez les autorisations du navigateur, puis réessayez."

/** Maps html5-qrcode / getUserMedia failures to actionable French copy. */
function describeCameraError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '')

  if (/secure|https/i.test(raw)) {
    return HTTPS_MESSAGE
  }

  if (/notallowed|permission|denied/i.test(raw)) {
    return "Accès à la caméra refusé. Autorisez la caméra pour ce site dans les réglages du navigateur, puis réessayez."
  }

  if (/notfound|no camera|device not found|requested device/i.test(raw)) {
    return 'Aucune caméra détectée sur cet appareil.'
  }

  if (/notreadable|trackstart|in use|could not start/i.test(raw)) {
    return 'La caméra est déjà utilisée par une autre application. Fermez-la, puis réessayez.'
  }

  if (/overconstrained|constraint/i.test(raw)) {
    return "Aucune caméra arrière compatible n'a été trouvée. Essayez un autre appareil."
  }

  return GENERIC_CAMERA_MESSAGE
}

/**
 * Stops the stream and removes the generated video/canvas nodes.
 *
 * `stop()` throws when the scanner never reached the scanning state, so the
 * state is checked first; `clear()` then empties the container for the next
 * camera session. Both calls are best-effort because an unmount must never
 * throw.
 */
async function releaseScanner(scanner: Html5Qrcode): Promise<void> {
  try {
    const state = scanner.getState()

    if (
      state === Html5QrcodeScannerState.SCANNING ||
      state === Html5QrcodeScannerState.PAUSED
    ) {
      await scanner.stop()
    }
  } catch {
    // The camera may already be closed by the browser.
  }

  try {
    scanner.clear()
  } catch {
    // The container may already be empty.
  }
}

interface QrCameraScannerProps {
  /** Kept for clarity: the parent renders the scanner only while active. */
  isActive: boolean
  /** Receives the decoded QR text; the 2 second cooldown is handled here. */
  onScan: (decodedText: string) => void
  /** Lets the parent badge reflect startup or permission failures. */
  onStatusChange?: (status: QrCameraStatus) => void
}

export type QrCameraStatus = 'starting' | 'running' | 'error'

/**
 * Thin, lifecycle-safe wrapper around html5-qrcode.
 *
 * The rear camera is requested through `facingMode: "environment"`. A 2 second
 * cooldown prevents the same QR code from firing several times while it is
 * still inside the frame.
 */
export function QrCameraScanner({
  isActive,
  onScan,
  onStatusChange,
}: QrCameraScannerProps) {
  const [phase, setPhase] = useState<'starting' | 'running' | 'error'>(
    'starting',
  )
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const elementIdRef = useRef('')
  const cooldownUntilRef = useRef(0)
  const onScanRef = useRef(onScan)
  const onStatusChangeRef = useRef(onStatusChange)

  // Lazy id generation keeps the DOM id stable across re-renders.
  if (!elementIdRef.current) {
    elementIdRef.current = `passcheck-qr-reader-${Math.random()
      .toString(36)
      .slice(2, 10)}`
  }

  useEffect(() => {
    onScanRef.current = onScan
  }, [onScan])

  useEffect(() => {
    onStatusChangeRef.current = onStatusChange
  }, [onStatusChange])

  useEffect(() => {
    if (!isActive) {
      return
    }

    let disposed = false

    setPhase('starting')
    onStatusChangeRef.current?.('starting')
    setErrorMessage(null)
    cooldownUntilRef.current = 0

    // The scanner can only be constructed once its target element exists.
    const scanner = new Html5Qrcode(elementIdRef.current, {
      verbose: false,
      formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
      // Prefer the native BarcodeDetector where available; html5-qrcode falls
      // back to its bundled decoder automatically.
      useBarCodeDetectorIfSupported: true,
    })

    const startPromise = (async () => {
      try {
        if (!window.isSecureContext) {
          if (!disposed) {
            setPhase('error')
            onStatusChangeRef.current?.('error')
            setErrorMessage(HTTPS_MESSAGE)
          }
          return
        }

        await scanner.start(
          { facingMode: 'environment' },
          { fps: 12, disableFlip: false },
          (decodedText) => {
            const now = Date.now()

            if (now < cooldownUntilRef.current) {
              return
            }

            cooldownUntilRef.current = now + SCAN_COOLDOWN_MS
            onScanRef.current(decodedText)
          },
          () => {
            // Called continuously while no QR code is in view; nothing to do.
          },
        )

        if (!disposed) {
          setPhase('running')
          onStatusChangeRef.current?.('running')
        }
      } catch (error) {
        if (!disposed) {
          setPhase('error')
          onStatusChangeRef.current?.('error')
          setErrorMessage(describeCameraError(error))
        }
      }
    })()

    return () => {
      disposed = true
      // Wait for an in-flight start before stopping, otherwise the stream can
      // be left open on mobile browsers after a fast unmount.
      void startPromise.finally(() => releaseScanner(scanner))
    }
  }, [isActive])

  if (!isActive) {
    return (
      <div className="flex min-h-[300px] flex-col items-center justify-center rounded-md border border-dashed border-stone-300 bg-canvas px-6 text-center">
        <CameraOff
          aria-hidden="true"
          className="h-8 w-8 text-stone-400"
          strokeWidth={1.75}
        />
        <p className="mt-3 text-sm font-medium text-ink">
          Caméra éteinte
        </p>
        <p className="mt-1 text-sm leading-6 text-muted">
          Démarrez la caméra pour contrôler les billets.
        </p>
      </div>
    )
  }

  return (
    <div className="relative overflow-hidden rounded-md bg-ink">
      {/*
        html5-qrcode injects the <video> and hidden canvas here. The element is
        always mounted so the scanner always has a target, even while erroring.
      */}
      <div
        id={elementIdRef.current}
        className="w-full [&_video]:block [&_video]:h-auto [&_video]:w-full"
        style={{ minHeight: VIEWFINDER_MIN_HEIGHT }}
      />

      {phase === 'running' ? (
        // Crisp corner brackets rather than a heavy border or overlay.
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 aspect-square w-[64%] max-w-[260px] -translate-x-1/2 -translate-y-1/2"
        >
          <span className="absolute left-0 top-0 h-8 w-8 rounded-tl-sm border-l-2 border-t-2 border-white/90" />
          <span className="absolute right-0 top-0 h-8 w-8 rounded-tr-sm border-r-2 border-t-2 border-white/90" />
          <span className="absolute bottom-0 left-0 h-8 w-8 rounded-bl-sm border-b-2 border-l-2 border-white/90" />
          <span className="absolute bottom-0 right-0 h-8 w-8 rounded-br-sm border-b-2 border-r-2 border-white/90" />
        </div>
      ) : null}

      {phase === 'starting' ? (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 flex flex-col items-center justify-center bg-ink px-6 text-center"
        >
          <Loader2
            aria-hidden="true"
            className="h-7 w-7 animate-spin text-white motion-reduce:animate-none"
            strokeWidth={1.75}
          />
          <p className="mt-3 text-sm font-medium text-white">
            Ouverture de la caméra...
          </p>
          <span className="sr-only">
            Autorisez l'accès à la caméra si le navigateur le demande.
          </span>
        </div>
      ) : null}

      {phase === 'error' ? (
        <div
          role="alert"
          className="absolute inset-0 flex flex-col items-center justify-center bg-canvas px-5 text-center"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-md border border-amber-200 bg-amber-50">
            <ShieldAlert
              aria-hidden="true"
              className="h-5 w-5 text-amber-700"
              strokeWidth={1.75}
            />
          </div>
          <p className="mt-3 text-sm font-semibold text-ink">
            Caméra indisponible
          </p>
          <p className="mt-1 max-w-xs text-sm leading-6 text-muted">
            {errorMessage ?? GENERIC_CAMERA_MESSAGE}
          </p>
          <p className="mt-3 max-w-xs text-xs leading-5 text-stone-500">
            Arrêtez la caméra puis relancez-la pour réessayer.
          </p>
        </div>
      ) : null}
    </div>
  )
}
