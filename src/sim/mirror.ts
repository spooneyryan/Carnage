// MIRRORS: where a tile, a point or a car's start has its twins.
//
// The arena editor paints through these and the arena generator builds
// through them, so a mirrored arena is the same arena from either side:
// left to right, top to bottom, both at once, or turned half round the
// middle (the one that gives two cars exactly the same drive).

export type Mirror = 'none' | 'x' | 'y' | 'both' | 'point'

export const MIRRORS: ReadonlyArray<{ id: Mirror; label: string }> = [
  { id: 'none', label: 'Off' },
  { id: 'x', label: 'Left ↔ right' },
  { id: 'y', label: 'Top ↕ bottom' },
  { id: 'both', label: 'Four ways' },
  { id: 'point', label: 'Turned half round' },
]

type Cell = [number, number]

/** The tile and its twins under the mirror, without repeats. */
export function mirrorCells(col: number, row: number, cols: number, rows: number, mirror: Mirror): Cell[] {
  const out: Cell[] = [[col, row]]
  const fx = cols - 1 - col
  const fy = rows - 1 - row
  if (mirror === 'x' || mirror === 'both') out.push([fx, row])
  if (mirror === 'y' || mirror === 'both') out.push([col, fy])
  if (mirror === 'both' || mirror === 'point') out.push([fx, fy])
  return dedupe(out)
}

/** The same for a point in pixels, such as a spot or a start. */
export function mirrorPoint(x: number, y: number, width: number, height: number, mirror: Mirror): Cell[] {
  const out: Cell[] = [[x, y]]
  if (mirror === 'x' || mirror === 'both') out.push([width - x, y])
  if (mirror === 'y' || mirror === 'both') out.push([x, height - y])
  if (mirror === 'both' || mirror === 'point') out.push([width - x, height - y])
  return dedupe(out)
}

/**
 * Where the OTHER car starts when one is placed under a mirror, facing the
 * mirrored way. Four ways has no single twin, so it turns half round.
 */
export function mirrorStart(x: number, y: number, angle: number, width: number, height: number, mirror: Mirror): { x: number; y: number; angle: number } | null {
  switch (mirror) {
    case 'none':
      return null
    case 'x':
      return { x: width - x, y, angle: wrapDegrees(180 - angle) }
    case 'y':
      return { x, y: height - y, angle: wrapDegrees(-angle) }
    case 'both':
    case 'point':
      return { x: width - x, y: height - y, angle: wrapDegrees(angle + 180) }
  }
}

export function wrapDegrees(angle: number): number {
  const a = Math.round(angle) % 360
  return a < 0 ? a + 360 : a
}

function dedupe(cells: Cell[]): Cell[] {
  const seen = new Set<string>()
  return cells.filter(([a, b]) => {
    const key = `${a},${b}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
