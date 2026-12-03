/**
 * A worn or dusty mouse wheel sometimes sends one notch the wrong way while it is turned ("wheel bounce"). In a
 * row that is scrolled to its end that shows as the row jumping back one notch and returning. A notch against the
 * way the wheel was just turning, this soon after, is taken as such a bounce; a person turning the wheel back
 * takes longer than this.
 */
export const BOUNCE_MS = 150
/** One wheel notch is about 100 px in Chromium on Windows; touchpads send many small steps and are left alone. */
export const NOTCH_MIN_PX = 50

/**
 * Returns a check for each wheel step (`deltaPx` in pixels, `time` in ms): false for a step to ignore as a bounce.
 * A step that is ignored does not count as the latest direction, so a real turn back is only held for BOUNCE_MS.
 */
export function createBounceFilter(): (deltaPx: number, time: number) => boolean {
  let lastDirection = 0
  let lastTime = Number.NEGATIVE_INFINITY
  return (deltaPx, time) => {
    const direction = Math.sign(deltaPx)
    if (direction === 0) return true
    const notch = Math.abs(deltaPx) >= NOTCH_MIN_PX
    if (notch && direction === -lastDirection && time - lastTime < BOUNCE_MS) return false
    lastDirection = direction
    lastTime = time
    return true
  }
}
