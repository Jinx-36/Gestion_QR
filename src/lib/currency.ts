/**
 * Display helpers for Ariary amounts.
 *
 * Prices are stored as plain integers (no cents), so every amount is formatted
 * without decimals and grouped with the French thousands separator:
 * `15000` becomes `15 000 Ar`. A zero price means free admission and is shown
 * as `Gratuit` instead of `0 Ar`.
 */

const ARIARY_FORMATTER = new Intl.NumberFormat('fr-FR', {
  maximumFractionDigits: 0,
})

export function formatAriary(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    return 'Gratuit'
  }

  // Intl uses a narrow no-break space in fr-FR; normalise it to a regular
  // space so the amount stays readable and searchable in the UI.
  const formatted = ARIARY_FORMATTER.format(Math.round(amount)).replace(
    /[\u202F\u00A0]/g,
    ' ',
  )

  return `${formatted} Ar`
}
