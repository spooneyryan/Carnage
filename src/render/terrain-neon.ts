// THE GROUND, NEON: the same ten kinds of ground as a dark grid lit in neon.
//
// Each kind keeps what it is and how it drives, in another dress:
//
//   dirt      the deck: near-black plates on a dim indigo grid, a circuit trace here and there
//   grass     the bio-grid: dark green, rows of bright ticks (slow, as grass is)
//   tarmac    the light road: smooth and dark, its edges drawn in cyan where it meets other ground
//   sand      amber static: a dot matrix
//   ice       glass: pale cyan panels with glints across them
//   mud       coolant: violet, in slow waves
//   oil       black ice: a slick with a magenta and cyan sheen
//   pit       the void: black, rimmed in hot red
//   rock      data blocks: dark violet monoliths outlined in light
//   concrete  the firewall: cyan-edged barrier blocks with a yellow bar on every other one
//
// Where two kinds of open ground meet, each draws a line of its own colour
// along the join, so a road is two bright rails and a patch of mud has a
// violet shore. It is painted with the same passes, in the same order, as
// the classic ground (terrain.ts), and from the same hash of position, so it
// is the same on every visit and on both players' screens.

import { GROUND, TILE } from '../sim/index.js'

type Hash = (x: number, y: number, salt?: number) => number
type CodeAt = (col: number, row: number) => number
type Paint = (ctx: CanvasRenderingContext2D, col: number, row: number, x: number, y: number) => void

interface NeonLook {
  base: string
  /** Its light: the lines along its edges, and the bright marks on it. */
  line: string
  /** The same, dimmed: its grid and its quiet marks. */
  dim: string
  /** On the minimap, where the near-black base would say nothing. */
  map: string
}

export const NEON_LOOKS: Record<string, NeonLook> = {
  d: { base: '#0b0d1a', line: '#4a52c8', dim: '#1b1f4a', map: '#171b36' },
  g: { base: '#06170f', line: '#1fd67a', dim: '#0e5a36', map: '#0f6b40' },
  t: { base: '#101422', line: '#22d3ee', dim: '#143848', map: '#1b7f96' },
  s: { base: '#1a1306', line: '#ffb22e', dim: '#6b4a10', map: '#8a6418' },
  i: { base: '#0e2a36', line: '#9ff3ff', dim: '#2f7f92', map: '#63c3d4' },
  w: { base: '#180b22', line: '#b14dff', dim: '#4a1f72', map: '#5f2a90' },
  o: { base: '#060609', line: '#ff3df0', dim: '#5a1458', map: '#4a104a' },
  p: { base: '#000000', line: '#ff2e5f', dim: '#5c0f24', map: '#000000' },
  '#': { base: '#151238', line: '#8b5cff', dim: '#2c2470', map: '#5a48d8' },
  c: { base: '#0f1d28', line: '#22d3ee', dim: '#14506a', map: '#1aa3b8' },
}

const lookOf = (code: number): NeonLook => NEON_LOOKS[GROUND[code]?.char ?? 'd'] ?? NEON_LOOKS.d!

/** The flat colour of a tile in the neon skin, for the minimap. */
export const neonTileColour = (code: number): string => lookOf(code).map

/**
 * A line of light along one edge of a tile, inside it: a wide faint band, a
 * narrower one, and the line itself. `side` is 0 left, 1 right, 2 top, 3 bottom.
 */
function edgeLight(ctx: CanvasRenderingContext2D, x: number, y: number, side: number, colour: string, strength = 1): void {
  ctx.fillStyle = colour
  for (const [wide, alpha] of [[8, 0.09], [4, 0.2], [1.6, 0.9]] as const) {
    ctx.globalAlpha = alpha * strength
    if (side === 0) ctx.fillRect(x, y, wide, TILE)
    else if (side === 1) ctx.fillRect(x + TILE - wide, y, wide, TILE)
    else if (side === 2) ctx.fillRect(x, y, TILE, wide)
    else ctx.fillRect(x, y + TILE - wide, TILE, wide)
  }
  ctx.globalAlpha = 1
}

const SIDES: ReadonlyArray<readonly [number, number]> = [[-1, 0], [1, 0], [0, -1], [0, 1]]

/** The four passes that paint a chunk of neon ground, in the order they are laid down. */
export function createNeonPasses(codeAt: CodeAt, hash: Hash): Paint[] {
  const solid = (col: number, row: number): boolean => GROUND[codeAt(col, row)]!.solid

  const paintGround: Paint = (ctx, col, row, x, y) => {
    const code = codeAt(col, row)
    const kind = GROUND[code]!
    // Under a solid tile, the deck it stands on, for its shadow to fall on.
    const look = kind.solid ? NEON_LOOKS.d! : lookOf(code)
    const ch = kind.solid ? 'd' : kind.char
    ctx.fillStyle = look.base
    ctx.fillRect(x, y, TILE, TILE)
    if (ch === 'p') {
      const g = ctx.createRadialGradient(x + TILE / 2, y + TILE / 2, 2, x + TILE / 2, y + TILE / 2, TILE * 0.8)
      g.addColorStop(0, '#000000')
      g.addColorStop(1, '#14030a')
      ctx.fillStyle = g
      ctx.fillRect(x, y, TILE, TILE)
      return
    }
    // The grid: every tile's top and left edge, dim.
    ctx.fillStyle = look.dim
    ctx.globalAlpha = ch === 'i' ? 0.55 : 0.9
    ctx.fillRect(x, y, TILE, 1)
    ctx.fillRect(x, y, 1, TILE)
    ctx.globalAlpha = 1
    if (kind.solid) return

    if (ch === 'd') {
      // A node where the grid lines cross, and now and then a trace across the plate.
      ctx.fillStyle = look.line
      ctx.globalAlpha = 0.45
      ctx.fillRect(x - 1, y - 1, 3, 3)
      if (hash(col, row, 99) < 0.14) {
        const sx = x + 6 + Math.floor(hash(col, row, 5) * 12)
        const sy = y + 8 + Math.floor(hash(col, row, 6) * 20)
        const run = 10 + Math.floor(hash(col, row, 7) * 14)
        const drop = hash(col, row, 8) < 0.5 ? -6 : 6
        ctx.globalAlpha = 0.5
        ctx.fillRect(sx, sy, run, 1.5)
        ctx.fillRect(sx + run, Math.min(sy, sy + drop), 1.5, Math.abs(drop) + 1.5)
        ctx.globalAlpha = 0.9
        ctx.fillRect(sx - 2, sy - 1, 3, 3.5)
      }
      ctx.globalAlpha = 1
    } else if (ch === 'g') {
      // Ticks standing in rows: what grows here.
      for (let k = 0; k < 10; k += 1) {
        const pick = hash(col, row, k * 3 + 3)
        ctx.fillStyle = pick < 0.3 ? look.line : look.dim
        ctx.globalAlpha = pick < 0.3 ? 0.75 : 1
        ctx.fillRect(x + 2 + hash(col, row, k * 3 + 1) * (TILE - 4), y + 2 + hash(col, row, k * 3 + 2) * (TILE - 10), 1.5, 4 + pick * 5)
      }
      ctx.globalAlpha = 1
    } else if (ch === 't') {
      // Smooth: two faint scan lines and a few specks.
      ctx.fillStyle = look.line
      ctx.globalAlpha = 0.07
      ctx.fillRect(x, y + 13, TILE, 1)
      ctx.fillRect(x, y + 27, TILE, 1)
      ctx.globalAlpha = 0.35
      for (let k = 0; k < 4; k += 1) ctx.fillRect(x + hash(col, row, k * 2 + 1) * TILE, y + hash(col, row, k * 2 + 2) * TILE, 1, 1)
      ctx.globalAlpha = 1
    } else if (ch === 's') {
      // A dot matrix, each dot as bright as the hash says.
      ctx.fillStyle = look.line
      for (let j = 0; j < 4; j += 1) {
        for (let i = 0; i < 4; i += 1) {
          ctx.globalAlpha = 0.12 + 0.6 * hash(col, row, j * 4 + i + 11) ** 2
          ctx.fillRect(x + 4 + i * 10, y + 4 + j * 10, 2, 2)
        }
      }
      ctx.globalAlpha = 1
    } else if (ch === 'i') {
      // Glass: a wash of light and a few glints running up across it.
      ctx.fillStyle = look.line
      ctx.globalAlpha = 0.07
      ctx.fillRect(x, y, TILE, TILE)
      ctx.strokeStyle = look.line
      ctx.lineWidth = 1
      for (let k = 0; k < 3; k += 1) {
        const sx = x + hash(col, row, k * 3 + 1) * (TILE - 14)
        const sy = y + 12 + hash(col, row, k * 3 + 2) * (TILE - 14)
        const long = 6 + hash(col, row, k * 3 + 3) * 10
        ctx.globalAlpha = 0.3 + 0.3 * hash(col, row, k + 30)
        ctx.beginPath()
        ctx.moveTo(sx, sy)
        ctx.lineTo(sx + long, sy - long)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    } else if (ch === 'w') {
      // Slow waves.
      ctx.lineWidth = 1.5
      for (let k = 0; k < 3; k += 1) {
        const sy = y + 7 + k * 12 + hash(col, row, k + 1) * 4
        ctx.strokeStyle = k === 1 ? look.line : look.dim
        ctx.globalAlpha = k === 1 ? 0.45 : 1
        ctx.beginPath()
        ctx.moveTo(x + 2, sy)
        ctx.bezierCurveTo(x + 12, sy - 5, x + 24, sy + 5, x + TILE - 2, sy)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    } else if (ch === 'o') {
      // The sheen: magenta, and cyan across it.
      const turn = hash(col, row, 7) * 3
      ctx.globalAlpha = 0.24
      ctx.fillStyle = look.line
      ctx.beginPath()
      ctx.ellipse(x + TILE / 2, y + TILE / 2, TILE * 0.36, TILE * 0.15, turn, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 0.16
      ctx.fillStyle = '#22d3ee'
      ctx.beginPath()
      ctx.ellipse(x + TILE / 2 + 4, y + TILE / 2 - 3, TILE * 0.22, TILE * 0.08, turn + 0.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1
    }
  }

  /** A line of each ground's own light where it meets another kind; a pit's rim where it meets anything. */
  const paintEdges: Paint = (ctx, col, row, x, y) => {
    const code = codeAt(col, row)
    if (GROUND[code]!.solid) return
    const look = lookOf(code)
    const pit = GROUND[code]!.char === 'p'
    SIDES.forEach(([dc, dr], side) => {
      const other = codeAt(col + dc, row + dr)
      if (other === code) return
      // Rock and concrete draw their own outline, over this.
      if (solid(col + dc, row + dr) && !pit) return
      edgeLight(ctx, x, y, side, look.line, pit ? 1 : 0.75)
    })
  }

  const paintShadow: Paint = (ctx, col, row, x, y) => {
    if (!solid(col, row)) return
    ctx.fillStyle = 'rgba(0,0,0,0.5)'
    ctx.fillRect(x + 7, y + 9, TILE, TILE)
  }

  const paintSolid: Paint = (ctx, col, row, x, y) => {
    const code = codeAt(col, row)
    if (!GROUND[code]!.solid) return
    const look = lookOf(code)
    const concrete = GROUND[code]!.char === 'c'
    ctx.fillStyle = look.base
    ctx.fillRect(x, y, TILE, TILE)
    if (concrete) {
      // A panel set into each block, and a yellow bar on every other one.
      ctx.strokeStyle = look.dim
      ctx.lineWidth = 1
      ctx.strokeRect(x + 4.5, y + 4.5, TILE - 9, TILE - 9)
      if ((col + row) % 2 === 0) {
        ctx.fillStyle = '#ffe93c'
        ctx.globalAlpha = 0.16
        ctx.fillRect(x + 6, y + TILE / 2 - 6, TILE - 12, 12)
        ctx.globalAlpha = 0.9
        ctx.fillRect(x + 8, y + TILE / 2 - 2, TILE - 16, 4)
        ctx.globalAlpha = 1
      }
    } else {
      // Windows in the block: most dark, one in a few lit.
      for (let k = 0; k < 6; k += 1) {
        const lit = hash(col, row, k + 40) < 0.16
        ctx.fillStyle = lit ? look.line : look.dim
        ctx.globalAlpha = lit ? 0.85 : 0.8
        const sx = x + 5 + Math.floor(hash(col, row, k + 50) * 5) * 6
        const sy = y + 5 + Math.floor(hash(col, row, k + 60) * 5) * 6
        ctx.fillRect(sx, sy, 4, 2.5)
      }
      ctx.globalAlpha = 1
    }
    // Light only where the mass ends, so a hill of blocks reads as one shape drawn in outline.
    SIDES.forEach(([dc, dr], side) => {
      if (codeAt(col + dc, row + dr) !== code) edgeLight(ctx, x, y, side, look.line, 1.1)
    })
  }

  return [paintGround, paintEdges, paintShadow, paintSolid]
}
