import { jsPDF } from 'jspdf'
import QRCode from 'qrcode'
import { formatTicketNumber } from './ticketFormat'
import type {
  EventRecord,
  TicketRecord,
  TicketsPerPage,
  TicketType,
} from '../types/database'

/**
 * Configurable A4 ticket-sheet builder.
 *
 * Every element is drawn with jsPDF: the event visual is an embedded
 * high-resolution bitmap, the QR code a lossless PNG and the cut guides vector
 * strokes. No html2canvas, no DOM rasterisation, no text besides the ticket
 * number.
 *
 * Ticket anatomy — two stacked zones, so nothing is ever printed on the visual:
 *
 * 1. Top zone: the event banner (`banner_url`) at its exact natural
 *    `naturalWidth / naturalHeight` ratio. It is never stretched, never
 *    cropped and never letterboxed, and it carries no overlay at all.
 * 2. Bottom zone: a pure-white band (`#FFFFFF`) exactly as wide as the banner,
 *    separated from it by a discreet `0.15 mm` `#E7E2DA` hairline. It holds the
 *    monospace ticket number on the left and the sharp QR code on the right,
 *    both vertically centred.
 *
 * The banner ratio decides the ticket shape, so the printable area is probed
 * on both A4 orientations and on the two matching grids of the requested
 * density (`2x3 / 3x2`, `2x4 / 4x2`, `2x5 / 5x2`). The combination that shows
 * the largest banner surface while keeping the footer scannable wins, and the
 * resulting jointive grid is centred on the sheet.
 *
 * Without a usable banner the top zone becomes a 16:9 Albâtre (`#FAF8F5`)
 * panel, so the two-zone anatomy never changes and the export never fails
 * because of a bad image.
 */

type PageOrientation = 'portrait' | 'landscape'

type RgbColor = readonly [number, number, number]

interface PageSize {
  width: number
  height: number
}

/** Only these two A4 orientations are candidates for the auto-fit. */
const PAGE_SIZES: Record<PageOrientation, PageSize> = {
  portrait: { width: 210, height: 297 },
  landscape: { width: 297, height: 210 },
}

const ORIENTATIONS: readonly PageOrientation[] = ['portrait', 'landscape']

/** Printer-safe margin kept on every side of every candidate grid. */
const PAGE_MARGIN = 5

/** Footer band: compact, never outside the 16-21 mm readability window. */
const FOOTER_MIN_HEIGHT = 16
const FOOTER_MAX_HEIGHT = 21
/** Taller slots receive a slightly taller band so proportions stay balanced. */
const FOOTER_HEIGHT_RATIO = 0.18
const FOOTER_LEFT_INSET = 2.5
const FOOTER_RIGHT_INSET = 2.5
const FOOTER_DIVIDER_WIDTH = 0.15

/** Quiet zone around the QR bitmap, inside the white band. */
const QR_QUIET_ZONE = 1.2
/** A printed QR smaller than this is not reliably instantaneous to scan. */
const QR_MIN_SIZE = 13.5
const QR_MAX_SIZE = 18.5
/** The QR never eats more than this share of the ticket width. */
const QR_MAX_WIDTH_RATIO = 0.45
/** QR resolution in pixels; `margin: 0` keeps the modules edge to edge. */
const QR_MODULE_PX = 512

/** Ticket number: Courier bold, 8-11 pt, scaled from the footer height. */
const NUMBER_MIN_PT = 8
const NUMBER_MAX_PT = 11
const NUMBER_HEIGHT_RATIO = 0.52
/** Below this size Courier is no longer legible in print: omit the number. */
const NUMBER_READABLE_FLOOR_PT = 5
/** Breathing room between the number and the QR quiet zone. */
const NUMBER_QR_GAP = 1.5
/** Courier is a fixed-width font: every glyph is exactly 0.6 em wide. */
const COURIER_CHAR_WIDTH = 0.6

/** Standard panel ratio used when no banner can be drawn. */
const FALLBACK_BANNER_RATIO = 16 / 9

/** Cut grid geometry: dashes drawn exactly on the ticket contours. */
const CUT_LINE_WIDTH = 0.2
const CUT_DASH = 1.6

/** Banner target resolution on the printed ticket, and its pixel ratio. */
const TARGET_DPI = 300
/** jsPDF font sizes are in points; layout maths are in millimetres. */
const PT_TO_MM = 25.4 / 72

const IMAGE_TIMEOUT_MS = 8000

/** Yield to the browser every N tickets so the loading state can repaint. */
const YIELD_EVERY = 20

/** Strict Albâtre palette matching DESIGN.md (warm neutrals + bordeaux). */
const COLORS = {
  ink: [28, 25, 23], // #1C1917 Charbon chaud
  cut: [168, 162, 158], // #A8A29E stone-400 dashed cut grid
  divider: [231, 226, 218], // #E7E2DA hairline chaude
  canvas: [250, 248, 245], // #FAF8F5 Albâtre fallback visual
  white: [255, 255, 255],
} as const satisfies Record<string, RgbColor>

interface GridShape {
  columns: number
  rows: number
}

/**
 * The two grids probed for every density. Both are evaluated on portrait and
 * landscape A4, i.e. four candidates per density before the ratio fit.
 */
const GRID_SHAPES: Record<TicketsPerPage, readonly GridShape[]> = {
  6: [
    { columns: 2, rows: 3 },
    { columns: 3, rows: 2 },
  ],
  8: [
    { columns: 2, rows: 4 },
    { columns: 4, rows: 2 },
  ],
  10: [
    { columns: 2, rows: 5 },
    { columns: 5, rows: 2 },
  ],
}

export interface TicketPdfOptions {
  event: EventRecord
  tickets: TicketRecord[]
  ticketsPerPage: TicketsPerPage
  /** Category printed inside the file name and used by the caller's filter. */
  ticketType: TicketType
  /** Called after each ticket is drawn so the UI can show progress. */
  onProgress?: (completed: number, total: number) => void
}

interface LoadedImage {
  dataUrl: string
  width: number
  height: number
}

/** Decoded banner kept alive until it has been rasterised once. */
interface BannerSource {
  image: HTMLImageElement
  naturalWidth: number
  naturalHeight: number
  ratio: number
  /** Releases the temporary blob URL used by the fetch path. */
  cleanup: () => void
}

interface TicketArtwork {
  qrDataUrl: string
  banner: LoadedImage | null
}

interface CellRect {
  x: number
  y: number
  width: number
  height: number
}

/** A fully resolved sheet layout: page, grid, ticket and footer metrics. */
interface SheetGeometry {
  orientation: PageOrientation
  pageWidth: number
  pageHeight: number
  columns: number
  rows: number
  /** Width of the banner — identical to the ticket and footer width. */
  ticketWidth: number
  /** Height of the visual zone: the banner is drawn here, untouched. */
  bannerHeight: number
  footerHeight: number
  /** Real printed ticket height, used for the cut guides. */
  ticketHeight: number
  qrSize: number
  numberFontSize: number
  /** Top-left corner of the jointive grid, centred on the page. */
  originX: number
  originY: number
}

/** One `(orientation, grid)` candidate before it is compared with the others. */
interface LayoutCandidate {
  orientation: PageOrientation
  pageWidth: number
  pageHeight: number
  columns: number
  rows: number
  ticketWidth: number
  bannerHeight: number
  footerHeight: number
  ticketHeight: number
  qrSize: number
  numberFontSize: number
  /** Banner surface shown on the sheet: the value we maximise. */
  bannerArea: number
  /** True when the QR stays inside its 13.5-18.5 mm readability window. */
  scannable: boolean
}

/**
 * Builds the PDF and downloads it as
 * `billets-<event-slug>-<category>-<ticketsPerPage>-par-page.pdf`.
 */
export async function generateTicketsPdf(
  options: TicketPdfOptions,
): Promise<void> {
  const document = await createTicketsPdf(options)

  document.save(
    buildFileName(
      options.event.title,
      options.ticketType,
      options.ticketsPerPage,
    ),
  )
}

/**
 * Builds the PDF without saving it. Exported separately so the layout can be
 * rendered/tested outside a browser download flow.
 */
export async function createTicketsPdf({
  event,
  tickets,
  ticketsPerPage,
  onProgress,
}: TicketPdfOptions): Promise<jsPDF> {
  if (tickets.length === 0) {
    throw new Error('No tickets to export.')
  }

  // The banner ratio decides the ticket shape. It is decoded once, then drawn
  // at the exact print size, so jsPDF places a ready-made bitmap instead of
  // scaling it itself.
  const banner = await loadBanner(event.banner_url)
  let geometry = computeSheetGeometry(ticketsPerPage, banner?.ratio ?? null)
  const bannerArtwork = banner
    ? rasterizeBanner(banner, geometry.ticketWidth)
    : null
  banner?.cleanup()

  // A tainted or corrupt bitmap cannot be embedded: recompute the sheet for the
  // 16:9 Albâtre fallback so the two-zone anatomy stays identical.
  if (banner && !bannerArtwork) {
    geometry = computeSheetGeometry(ticketsPerPage, null)
  }

  const document = new jsPDF({
    orientation: geometry.orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  })

  const ticketsPerSheet = geometry.columns * geometry.rows
  const total = tickets.length
  /** Tickets already drawn on the page that is still open. */
  let ticketsOnPage = 0

  for (let index = 0; index < total; index += 1) {
    const ticket = tickets[index]

    // A new page starts exactly when the previous sheet is full. The cut guides
    // are drawn last, once per page, so every guide sits above the artwork.
    if (index > 0 && index % ticketsPerSheet === 0) {
      drawCutGuides(document, geometry, ticketsOnPage)
      document.addPage('a4', geometry.orientation)
      ticketsOnPage = 0
    }

    // QR codes are generated one at a time: each one needs a canvas, and
    // building hundreds of them up-front would spike memory usage.
    const qrDataUrl = await QRCode.toDataURL(ticket.qr_token, {
      margin: 0,
      width: QR_MODULE_PX,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    })

    const slot = index % ticketsPerSheet
    const column = slot % geometry.columns
    const row = Math.floor(slot / geometry.columns)

    drawTicket(
      document,
      ticket,
      geometry,
      {
        x: geometry.originX + column * geometry.ticketWidth,
        y: geometry.originY + row * geometry.ticketHeight,
        width: geometry.ticketWidth,
        height: geometry.ticketHeight,
      },
      { qrDataUrl, banner: bannerArtwork },
    )

    onProgress?.(index + 1, total)
    ticketsOnPage += 1

    if ((index + 1) % YIELD_EVERY === 0) {
      await yieldToBrowser()
    }
  }

  // The final page is still open: close its guides after all its tickets.
  drawCutGuides(document, geometry, ticketsOnPage)

  return document
}

/**
 * Picks the `(orientation, columns, rows)` combination that displays the
 * largest banner surface on the A4 sheet.
 *
 * For each candidate the ticket width is the largest rectangle with the exact
 * banner ratio that fits `(slotWidth, slotHeight - footerHeight)`. Because the
 * footer is deducted before the fit, the visual can never be covered by the
 * QR code or the ticket number. Candidates whose QR would fall under the
 * 13.5 mm scannability floor are only used when nothing better exists (for
 * example an extreme 1:10 poster on a 5-column grid).
 */
function computeSheetGeometry(
  ticketsPerPage: TicketsPerPage,
  bannerRatio: number | null,
): SheetGeometry {
  const ratio = normalizeBannerRatio(bannerRatio)
  let best: LayoutCandidate | null = null
  let bestScannable: LayoutCandidate | null = null

  for (const orientation of ORIENTATIONS) {
    const page = PAGE_SIZES[orientation]
    const usableWidth = page.width - PAGE_MARGIN * 2
    const usableHeight = page.height - PAGE_MARGIN * 2

    for (const grid of GRID_SHAPES[ticketsPerPage]) {
      const candidate = fitCandidate(
        orientation,
        page,
        usableWidth,
        usableHeight,
        grid,
        ratio,
      )

      if (!candidate) {
        continue
      }

      if (!best || candidate.bannerArea > best.bannerArea) {
        best = candidate
      }

      if (
        candidate.scannable &&
        (!bestScannable || candidate.bannerArea > bestScannable.bannerArea)
      ) {
        bestScannable = candidate
      }
    }
  }

  const chosen = bestScannable ?? best

  if (!chosen) {
    // Unreachable with the fixed A4 formats, but never leave the caller with an
    // undefined layout if the constants are ever tuned.
    throw new Error('Unable to fit a ticket sheet on an A4 page.')
  }

  // The grid has no gutters: every ticket is jointive, so the dashed guides can
  // be drawn once on the real contours. It is centred, and the leftover space
  // stays evenly split between the two page margins.
  const gridWidth = chosen.columns * chosen.ticketWidth
  const gridHeight = chosen.rows * chosen.ticketHeight

  return {
    orientation: chosen.orientation,
    pageWidth: chosen.pageWidth,
    pageHeight: chosen.pageHeight,
    columns: chosen.columns,
    rows: chosen.rows,
    ticketWidth: chosen.ticketWidth,
    bannerHeight: chosen.bannerHeight,
    footerHeight: chosen.footerHeight,
    ticketHeight: chosen.ticketHeight,
    qrSize: chosen.qrSize,
    numberFontSize: chosen.numberFontSize,
    originX: (chosen.pageWidth - gridWidth) / 2,
    originY: (chosen.pageHeight - gridHeight) / 2,
  }
}

/** Fits one `(orientation, grid)` candidate, or returns `null` if it cannot. */
function fitCandidate(
  orientation: PageOrientation,
  page: PageSize,
  usableWidth: number,
  usableHeight: number,
  grid: GridShape,
  ratio: number,
): LayoutCandidate | null {
  const slotWidth = usableWidth / grid.columns
  const slotHeight = usableHeight / grid.rows
  const footerHeight = clamp(
    slotHeight * FOOTER_HEIGHT_RATIO,
    FOOTER_MIN_HEIGHT,
    FOOTER_MAX_HEIGHT,
  )

  // The footer is subtracted first: the banner only ever uses what is left, so
  // no QR code or ticket number can sit on top of it.
  const maxBannerHeight = slotHeight - footerHeight

  if (maxBannerHeight <= 0) {
    return null
  }

  // Largest banner with the source ratio inside the visual slot: the width is
  // limited either by the column width or by the remaining height.
  const ticketWidth = Math.min(slotWidth, maxBannerHeight * ratio)

  if (ticketWidth <= 0) {
    return null
  }

  const bannerHeight = ticketWidth / ratio
  const qrSize = computeQrSize(footerHeight, ticketWidth)

  return {
    orientation,
    pageWidth: page.width,
    pageHeight: page.height,
    columns: grid.columns,
    rows: grid.rows,
    ticketWidth,
    bannerHeight,
    footerHeight,
    ticketHeight: bannerHeight + footerHeight,
    qrSize,
    numberFontSize: computeNumberFontSize(footerHeight),
    bannerArea: ticketWidth * bannerHeight,
    scannable:
      qrSize >= QR_MIN_SIZE - 0.01 &&
      qrSize + QR_QUIET_ZONE * 2 <= footerHeight + 0.01,
  }
}

/**
 * QR side for a given footer: as large as the band allows, inside the
 * 13.5-18.5 mm window and never above 45 % of the ticket width.
 *
 * The white band itself is the quiet zone, so the bitmap only needs the
 * explicit `1.2 mm` ring kept free on each side.
 */
function computeQrSize(footerHeight: number, ticketWidth: number): number {
  const byFooter = footerHeight - QR_QUIET_ZONE * 2
  const ceiling = Math.min(QR_MAX_SIZE, ticketWidth * QR_MAX_WIDTH_RATIO)
  // A very narrow ticket wins over the 13.5 mm floor: overflowing is worse.
  const floor = Math.min(QR_MIN_SIZE, ceiling)

  return Math.max(floor, Math.min(byFooter, ceiling))
}

/** Ticket number size in points, proportional to the footer height (8-11 pt). */
function computeNumberFontSize(footerHeight: number): number {
  return clamp(
    footerHeight * NUMBER_HEIGHT_RATIO,
    NUMBER_MIN_PT,
    NUMBER_MAX_PT,
  )
}

/** Draws the two stacked zones of one ticket. */
function drawTicket(
  document: jsPDF,
  ticket: TicketRecord,
  geometry: SheetGeometry,
  cell: CellRect,
  artwork: TicketArtwork,
): void {
  drawBannerZone(document, geometry, cell, artwork.banner)
  drawFooterBand(document, geometry, cell)
  drawTicketNumber(document, geometry, cell, ticket.ticket_number)
  drawQrCode(document, geometry, cell, artwork.qrDataUrl)
}

/**
 * Paints the visual zone: the banner bitmap, or the 16:9 Albâtre panel when the
 * event has no usable image. Both fill the zone exactly, so no white or beige
 * band can appear on the sides, and nothing is drawn on top of it.
 */
function drawBannerZone(
  document: jsPDF,
  geometry: SheetGeometry,
  cell: CellRect,
  banner: LoadedImage | null,
): void {
  if (banner) {
    try {
      document.addImage(
        banner.dataUrl,
        'PNG',
        cell.x,
        cell.y,
        cell.width,
        geometry.bannerHeight,
        undefined,
        // 'SLOW' = lossless Flate re-encoding: no fast, destructive pass.
        'SLOW',
      )
      return
    } catch {
      // A corrupt bitmap must never abort the export: fall back to Albâtre.
    }
  }

  setFill(document, COLORS.canvas)
  document.rect(cell.x, cell.y, cell.width, geometry.bannerHeight, 'F')
}

/**
 * Paints the dedicated white band under the visual and the hairline that
 * separates the two zones. The band is exactly as wide as the banner.
 *
 * The divider stroke starts *below* the banner edge instead of being centred on
 * it: a centred hairline would shave half of its width off the visual, and no
 * poster pixel may be covered by the footer.
 */
function drawFooterBand(
  document: jsPDF,
  geometry: SheetGeometry,
  cell: CellRect,
): void {
  const top = cell.y + geometry.bannerHeight

  setFill(document, COLORS.white)
  document.rect(cell.x, top, geometry.ticketWidth, geometry.footerHeight, 'F')

  document.setDrawColor(...COLORS.divider)
  document.setLineWidth(FOOTER_DIVIDER_WIDTH)
  document.line(
    cell.x,
    top + FOOTER_DIVIDER_WIDTH / 2,
    cell.x + geometry.ticketWidth,
    top + FOOTER_DIVIDER_WIDTH / 2,
  )
}

/**
 * Ticket number, monospace bold, vertically centred on the left of the footer.
 *
 * jsPDF's built-in Courier keeps the digits unambiguous without shipping a
 * font file. The size follows the footer height (8-11 pt) and is capped by the
 * width still free next to the QR block, so it can never collide with it, even
 * on a pathological layout where the poster ratio makes the ticket very narrow.
 */
function drawTicketNumber(
  document: jsPDF,
  geometry: SheetGeometry,
  cell: CellRect,
  ticketNumber: number,
): void {
  const label = formatTicketNumber(ticketNumber)
  // Very narrow tickets (extreme poster ratios) shrink the insets instead of
  // letting the number run under the QR code.
  const leftInset = Math.min(FOOTER_LEFT_INSET, geometry.ticketWidth * 0.06)
  const rightInset = Math.min(FOOTER_RIGHT_INSET, geometry.ticketWidth * 0.06)
  const qrBox = geometry.qrSize + QR_QUIET_ZONE * 2
  const availableWidth =
    geometry.ticketWidth - leftInset - rightInset - qrBox - NUMBER_QR_GAP

  if (availableWidth <= 0.5) {
    // No usable space left: a number that cannot be read without overlapping
    // the QR code is worse than no number at all.
    return
  }

  const maxByWidth =
    availableWidth / (label.length * COURIER_CHAR_WIDTH * PT_TO_MM)
  const fontSize = Math.min(geometry.numberFontSize, maxByWidth, NUMBER_MAX_PT)

  if (fontSize < NUMBER_READABLE_FLOOR_PT) {
    // An unreadable speck is noise, not an identifier.
    return
  }

  document.setFont('courier', 'bold')
  document.setFontSize(fontSize)
  document.setTextColor(...COLORS.ink)

  // `middle` puts the glyph block on the band's optical centre line, the same
  // line the QR code is centred on.
  const centreY = cell.y + geometry.bannerHeight + geometry.footerHeight / 2

  document.text(label, cell.x + leftInset, centreY, { baseline: 'middle' })
}

/**
 * QR code in the white band, vertically centred and flush with the right inset.
 *
 * The PNG is generated with `margin: 0`, so the modules start at its edges; the
 * footer's white surface around it is the quiet zone, reinforced by an explicit
 * `QR_QUIET_ZONE` ring kept free of any other mark.
 */
function drawQrCode(
  document: jsPDF,
  geometry: SheetGeometry,
  cell: CellRect,
  qrDataUrl: string,
): void {
  const box = geometry.qrSize + QR_QUIET_ZONE * 2
  const footerTop = cell.y + geometry.bannerHeight
  const x = cell.x + geometry.ticketWidth - FOOTER_RIGHT_INSET - box
  const y = footerTop + (geometry.footerHeight - box) / 2

  document.addImage(
    qrDataUrl,
    'PNG',
    x + QR_QUIET_ZONE,
    y + QR_QUIET_ZONE,
    geometry.qrSize,
    geometry.qrSize,
    undefined,
    // Lossless embedding keeps the printed modules perfectly sharp.
    'SLOW',
  )
}

/**
 * Fine warm-grey dashed guides drawn exactly on the ticket contours.
 *
 * Only the edges of the tickets actually printed on the page are stroked: the
 * last sheet of a batch is usually partially filled, and an empty slot must not
 * be surrounded by a phantom frame. Edges shared by two adjacent tickets are
 * drawn once, so the dashes stay aligned across the seam and no line is drawn
 * twice. The coordinates come from `ticketWidth` / `ticketHeight`, i.e. the real
 * printed contours.
 */
function drawCutGuides(
  document: jsPDF,
  geometry: SheetGeometry,
  ticketsOnPage: number,
): void {
  document.setDrawColor(...COLORS.cut)
  document.setLineWidth(CUT_LINE_WIDTH)
  document.setLineDashPattern([CUT_DASH, CUT_DASH], 0)

  const drawn = new Set<string>()

  const stroke = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ): void => {
    const key = `${x1.toFixed(3)}:${y1.toFixed(3)}:${x2.toFixed(3)}:${y2.toFixed(3)}`
    const reversed = `${x2.toFixed(3)}:${y2.toFixed(3)}:${x1.toFixed(3)}:${y1.toFixed(3)}`

    if (drawn.has(key) || drawn.has(reversed)) {
      return
    }

    drawn.add(key)
    document.line(x1, y1, x2, y2)
  }

  for (let slot = 0; slot < ticketsOnPage; slot += 1) {
    const column = slot % geometry.columns
    const row = Math.floor(slot / geometry.columns)
    const left = geometry.originX + column * geometry.ticketWidth
    const top = geometry.originY + row * geometry.ticketHeight
    const right = left + geometry.ticketWidth
    const bottom = top + geometry.ticketHeight

    stroke(left, top, right, top)
    stroke(right, top, right, bottom)
    stroke(left, bottom, right, bottom)
    stroke(left, top, left, bottom)
  }

  document.setLineDashPattern([], 0)
}

/** Returns a finite, positive ratio or the standard 16:9 fallback. */
function normalizeBannerRatio(ratio: number | null): number {
  if (!ratio || !Number.isFinite(ratio) || ratio <= 0) {
    return FALLBACK_BANNER_RATIO
  }

  return ratio
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/**
 * Fetches the optional banner and keeps it decoded just long enough to read
 * its natural ratio.
 *
 * Primary path: `fetch` the URL as a blob, so the pixels are same-origin and
 * the canvas can be exported without tainting. If the network or CORS blocks
 * that request, a direct `Image` load is attempted as a second chance; any
 * failure still returns `null` and the ticket falls back to its Albâtre panel.
 */
async function loadBanner(url: string | null): Promise<BannerSource | null> {
  if (!url) {
    return null
  }

  const fromFetch = await loadBannerFromFetch(url)

  if (fromFetch) {
    return fromFetch
  }

  return loadBannerDirect(url)
}

async function loadBannerFromFetch(
  url: string,
): Promise<BannerSource | null> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), IMAGE_TIMEOUT_MS)

  try {
    const response = await fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      signal: controller.signal,
    })

    if (!response.ok) {
      return null
    }

    const blob = await response.blob()

    if (!blob.type.startsWith('image/')) {
      return null
    }

    const objectUrl = URL.createObjectURL(blob)

    try {
      const image = await loadImageElement(objectUrl)
      const source = toBannerSource(image, () => URL.revokeObjectURL(objectUrl))

      if (!source) {
        URL.revokeObjectURL(objectUrl)
      }

      return source
    } catch {
      URL.revokeObjectURL(objectUrl)
      return null
    }
  } catch {
    // Offline, CORS or timeout: let the direct-load fallback try.
    return null
  } finally {
    clearTimeout(timeout)
  }
}

async function loadBannerDirect(url: string): Promise<BannerSource | null> {
  let timeout: ReturnType<typeof setTimeout> | undefined

  try {
    const image = await Promise.race([
      loadImageElement(url, 'anonymous'),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error('Image timed out.')),
          IMAGE_TIMEOUT_MS,
        )
      }),
    ])

    return toBannerSource(image, () => {})
  } catch {
    // CORS-tainted canvas or unreachable host: keep the Albâtre panel.
    return null
  } finally {
    if (timeout !== undefined) {
      clearTimeout(timeout)
    }
  }
}

function toBannerSource(
  image: HTMLImageElement,
  cleanup: () => void,
): BannerSource | null {
  const naturalWidth = image.naturalWidth || image.width
  const naturalHeight = image.naturalHeight || image.height

  if (naturalWidth === 0 || naturalHeight === 0) {
    cleanup()
    return null
  }

  return {
    image,
    naturalWidth,
    naturalHeight,
    ratio: naturalWidth / naturalHeight,
    cleanup,
  }
}

function loadImageElement(
  src: string,
  crossOrigin?: 'anonymous',
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()

    if (crossOrigin) {
      image.crossOrigin = crossOrigin
    }

    image.decoding = 'async'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Image failed to load.'))
    image.src = src
  })
}

/**
 * Rasterises the banner at ~300 DPI for the final ticket width.
 *
 * The pixel height is derived from the natural width/height ratio, never from
 * a crop, so the bitmap keeps the exact proportions of the original file. jsPDF
 * then draws it in a zone computed from that same ratio: no stretch, no crop,
 * no letterbox band.
 */
function rasterizeBanner(
  source: BannerSource,
  ticketWidth: number,
): LoadedImage | null {
  const width = Math.max(1, Math.round((ticketWidth / 25.4) * TARGET_DPI))
  const height = Math.max(1, Math.round(width / source.ratio))

  try {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height

    const context = canvas.getContext('2d')

    if (!context) {
      return null
    }

    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(
      source.image,
      0,
      0,
      source.naturalWidth,
      source.naturalHeight,
      0,
      0,
      width,
      height,
    )

    // Lossless PNG: office printers receive the same pixels the canvas drew.
    return { dataUrl: canvas.toDataURL('image/png'), width, height }
  } catch {
    // A tainted canvas (missing CORS headers) cannot be exported.
    return null
  }
}

function setFill(document: jsPDF, color: RgbColor): void {
  document.setFillColor(color[0], color[1], color[2])
}

/** Lets the browser paint the progress indicator between ticket batches. */
function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
}

/** Accent-free, filesystem-safe slug for the downloaded file name. */
function slugify(value: string): string {
  const slug = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)

  return slug || 'evenement'
}

function buildFileName(
  eventTitle: string,
  ticketType: TicketType,
  ticketsPerPage: TicketsPerPage,
): string {
  return `billets-${slugify(eventTitle)}-${ticketType}-${ticketsPerPage}-par-page.pdf`
}
