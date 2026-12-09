/**
 * Audible and haptic feedback for the entrance scanner.
 *
 * Browsers (iOS Safari in particular) only unlock audio after a user gesture,
 * so `unlockAudioFeedback()` must be called from the tap that starts the
 * camera. Every playback call is intentionally fire-and-forget: a muted phone,
 * a missing AudioContext or a denied vibration permission must never stop a
 * ticket from being scanned.
 */

export type ScanFeedbackTone = 'valid' | 'error'

/** One shared context avoids exhausting the browser's audio context limit. */
let audioContext: AudioContext | null = null

type AudioContextConstructor = typeof AudioContext

/** Reads the prefixed constructor still used by older iOS Safari versions. */
function getAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === 'undefined') {
    return null
  }

  const legacyWindow = window as Window & {
    webkitAudioContext?: AudioContextConstructor
  }

  return window.AudioContext ?? legacyWindow.webkitAudioContext ?? null
}

function getAudioContext(): AudioContext | null {
  const AudioContextImpl = getAudioContextConstructor()

  if (!AudioContextImpl) {
    return null
  }

  if (!audioContext || audioContext.state === 'closed') {
    try {
      audioContext = new AudioContextImpl()
    } catch {
      return null
    }
  }

  return audioContext
}

/**
 * Resumes the AudioContext from inside a user gesture.
 *
 * A nearly silent pulse is scheduled as well: Safari sometimes keeps the
 * context suspended until it has actually played a buffer.
 */
export async function unlockAudioFeedback(): Promise<void> {
  const context = getAudioContext()

  if (!context) {
    return
  }

  try {
    if (context.state === 'suspended') {
      await context.resume()
    }

    if (context.state !== 'running') {
      return
    }

    const oscillator = context.createOscillator()
    const gain = context.createGain()
    const now = context.currentTime

    // Inaudible on purpose: this only primes the audio pipeline.
    gain.gain.setValueAtTime(0.0001, now)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.start(now)
    oscillator.stop(now + 0.01)
    oscillator.onended = () => {
      oscillator.disconnect()
      gain.disconnect()
    }
  } catch {
    // Audio is optional feedback; the scanner keeps working without it.
  }
}

/**
 * Schedules a short enveloped tone.
 *
 * The exponential ramps avoid the click that a hard gain start/stop produces,
 * which is important on phone speakers held close to the ear.
 */
function scheduleTone(
  context: AudioContext,
  options: {
    frequency: number
    startTime: number
    duration: number
    peakGain: number
    type: OscillatorType
    endFrequency?: number
  },
): void {
  const { frequency, startTime, duration, peakGain, type, endFrequency } =
    options

  const oscillator = context.createOscillator()
  const gain = context.createGain()

  oscillator.type = type
  oscillator.frequency.setValueAtTime(frequency, startTime)

  if (endFrequency !== undefined) {
    oscillator.frequency.linearRampToValueAtTime(
      endFrequency,
      startTime + duration,
    )
  }

  gain.gain.setValueAtTime(0.0001, startTime)
  gain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration)

  oscillator.connect(gain)
  gain.connect(context.destination)

  oscillator.start(startTime)
  oscillator.stop(startTime + duration + 0.03)
  oscillator.onended = () => {
    oscillator.disconnect()
    gain.disconnect()
  }
}

/**
 * Plays the scan tone.
 *
 * `valid` is a bright two-note rise; every refusal uses a lower descending
 * sawtooth so the two outcomes are unmistakable in a noisy venue.
 */
async function playTones(tone: ScanFeedbackTone): Promise<void> {
  const context = getAudioContext()

  if (!context) {
    return
  }

  try {
    if (context.state === 'suspended') {
      await context.resume()
    }

    // Still suspended: the browser blocked audio. Stay silent instead of
    // delaying the scanner or throwing.
    if (context.state !== 'running') {
      return
    }

    const now = context.currentTime + 0.01

    if (tone === 'valid') {
      scheduleTone(context, {
        frequency: 880,
        startTime: now,
        duration: 0.1,
        peakGain: 0.16,
        type: 'sine',
      })
      scheduleTone(context, {
        frequency: 1318.51,
        startTime: now + 0.1,
        duration: 0.14,
        peakGain: 0.14,
        type: 'sine',
      })
      return
    }

    scheduleTone(context, {
      frequency: 320,
      endFrequency: 240,
      startTime: now,
      duration: 0.16,
      peakGain: 0.18,
      type: 'sawtooth',
    })
    scheduleTone(context, {
      frequency: 320,
      endFrequency: 190,
      startTime: now + 0.22,
      duration: 0.2,
      peakGain: 0.18,
      type: 'sawtooth',
    })
  } catch {
    // Never let audio failures surface as scan failures.
  }
}

/**
 * Fires the haptic pattern safely.
 *
 * `navigator.vibrate` is absent on iOS Safari and may be blocked in some
 * browsers, so availability is checked before every call.
 */
function triggerVibration(tone: ScanFeedbackTone): void {
  try {
    if (
      typeof navigator === 'undefined' ||
      typeof navigator.vibrate !== 'function'
    ) {
      return
    }

    // Short pulse for a valid entry, double pulse for any refusal.
    navigator.vibrate(tone === 'valid' ? 60 : [90, 70, 90])
  } catch {
    // Best effort only.
  }
}

/** Plays the tone and vibration that match the scan outcome. */
export function playScanFeedback(tone: ScanFeedbackTone): void {
  triggerVibration(tone)
  void playTones(tone)
}
