import { useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'

function rootFontPx(): number {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
}

/**
 * Renders only the table rows in (or near) the visible part of `scrollRef`. Rows stay real <tr> elements, so
 * column widths, the sticky header and per-row context menus work as before; two spacer rows stand in for the
 * rows above and below. Each rendered row must carry `data-index` and `ref={measure}` so real heights (which
 * change with density, UI scale and wrapped tags) replace the estimate.
 */
export function useVirtualRows(count: number, { rowRem, headerRem = 0, overscan = 8 }: { rowRem: number; headerRem?: number; overscan?: number }) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const px = rootFontPx()
  const headerPx = headerRem * px
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowRem * px,
    // The table header sits inside the scroll box above the first row.
    paddingStart: headerPx,
    overscan,
    // React 19 warns about flushSync inside effects; plain state updates are smooth enough for a list.
    useFlushSync: false
  })
  const items = virtualizer.getVirtualItems()
  const first = items[0]
  const last = items[items.length - 1]
  return {
    scrollRef,
    items,
    padTop: first ? first.start - headerPx : 0,
    padBottom: last ? virtualizer.getTotalSize() - last.end : 0,
    measure: virtualizer.measureElement
  }
}

/** Empty row that keeps the scroll height of rows that are not rendered. */
export function SpacerRow({ height }: { height: number }) {
  if (height <= 0) return null
  return <tr aria-hidden style={{ height }} />
}
