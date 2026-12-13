// The ground, painted once and kept.
//
// An arena is thousands of pixels on a side, far too big for one canvas, so
// it is painted in chunks of twelve tiles as the camera first sees them and
// kept in a small cache: the same idea as GameBase's tile layer (paint what
// changed, never repaint what did not), for a picture with shadows and soft
// edges that cross tile boundaries. Every speck of texture comes from a hash
// of its position, so the ground looks the same on every visit and on both
// players' screens.

import { GROUND, TILE, type ArenaWorld } from '../sim/index.js'

export const CHUNK_TILES = 12
const CHUNK = CHUNK_TILES * TILE
const MAX_CHUNKS = 90

/** A repeatable 0..1 from a position and a salt. Presentation only. */
export function hash(x: number, y: number, salt = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(salt | 0, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

const CODE = Object.fromEntries(GROUND.map((kind, index) => [kind.char, index])) as Record<string, number>

interface Look {
  base: string
  dark: string
  light: string
}

const LOOKS: Record<string, Look> = {
  d: { base: '#80603d', dark: '#6b4f31', light: '#9a7a52' },
  g: { base: '#4b7a35', dark: '#3c652a', light: '#65953f' },
  t: { base: '#46494f', dark: '#3a3d42', light: '#55585f' },
  s: { base: '#cdb17a', dark: '#b89a62', light: '#e0c793' },
  i: { base: '#bfe3f0', dark: '#9fcde0', light: '#e8f8ff' },
  w: { base: '#55432d', dark: '#433422', light: '#6d5a40' },
  o: { base: '#16151a', dark: '#0c0b0f', light: '#2a2833' },
  p: { base: '#060607', dark: '#000000', light: '#141416' },
  '#': { base: '#77706a', dark: '#5a544f', light: '#968f87' },
  c: { base: '#aaa69d', dark: '#8c887f', light: '#c8c4ba' },
}

const lookOf = (code: number): Look => LOOKS[GROUND[code]?.char ?? 'd'] ?? LOOKS.d!

/** The flat colour of a tile, for the minimap and for a chunk not painted yet. */
export function tileColour(code: number): string {
  return lookOf(code).base
}

export interface Terrain {
  /** Draw the visible part of the arena; `ctx` is already in world space. */
  draw(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, budget: { paints: number }): void
  /** Paint the chunks round a point now, before anyone is looking. */
  warm(x: number, y: number, radius: number): void
  /** A small picture of the whole arena, one pixel a tile. */
  readonly map: HTMLCanvasElement
}

export function createTerrain(world: ArenaWorld): Terrain {
  const chunks = new Map<number, HTMLCanvasElement>()
  const chunkCols = Math.ceil(world.cols / CHUNK_TILES)
  const chunkRows = Math.ceil(world.rows / CHUNK_TILES)

  const codeAt = (col: number, row: number): number => {
    if (col < 0 || row < 0 || col >= world.cols || row >= world.rows) return CODE['#']!
    return world.cells[row * world.cols + col]!
  }
  const isSolid = (col: number, row: number): boolean => GROUND[codeAt(col, row)]!.solid

  function paintGround(ctx: CanvasRenderingContext2D, col: number, row: number, x: number, y: number): void {
    const code = codeAt(col, row)
    const kind = GROUND[code]!
    const look = lookOf(code)
    // Under a solid tile, paint the ground it stands on, for the shadow to fall on.
    const groundLook = kind.solid ? LOOKS.d! : look
    ctx.fillStyle = groundLook.base
    ctx.fillRect(x, y, TILE, TILE)
    if (kind.solid) return
    const ch = kind.char
    if (ch === 'p') {
      const g = ctx.createRadialGradient(x + TILE / 2, y + TILE / 2, 2, x + TILE / 2, y + TILE / 2, TILE * 0.75)
      g.addColorStop(0, '#000')
      g.addColorStop(1, '#17120d')
      ctx.fillStyle = g
      ctx.fillRect(x, y, TILE, TILE)
      return
    }
    // Specks: a few dozen small marks per tile in the darker and lighter tone.
    const specks = ch === 't' ? 26 : ch === 'i' ? 6 : 18
    for (let k = 0; k < specks; k += 1) {
      const sx = x + hash(col, row, k * 3 + 1) * TILE
      const sy = y + hash(col, row, k * 3 + 2) * TILE
      const pick = hash(col, row, k * 3 + 3)
      ctx.fillStyle = pick < 0.5 ? look.dark : look.light
      if (ch === 'g') {
        ctx.fillRect(sx, sy, 1.5, 4 + pick * 3)
      } else if (ch === 's') {
        ctx.fillRect(sx, sy, 5 + pick * 6, 1)
      } else if (ch === 'i') {
        ctx.globalAlpha = 0.6
        ctx.fillRect(sx, sy, 10 + pick * 14, 1.5)
        ctx.globalAlpha = 1
      } else {
        const r = ch === 't' ? 1 : 1 + pick * 2
        ctx.fillRect(sx, sy, r, r)
      }
    }
    if (ch === 'd' && hash(col, row, 99) < 0.12) {
      // A pebble.
      ctx.fillStyle = '#5e4a35'
      ctx.beginPath()
      ctx.ellipse(x + hash(col, row, 5) * TILE, y + hash(col, row, 6) * TILE, 3, 2, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    if (ch === 'o' || ch === 'w') {
      // A sheen.
      ctx.globalAlpha = ch === 'o' ? 0.18 : 0.12
      ctx.fillStyle = ch === 'o' ? '#7a5cff' : '#c9d6e0'
      ctx.beginPath()
      ctx.ellipse(x + TILE / 2, y + TILE / 2, TILE * 0.35, TILE * 0.15, hash(col, row, 7) * 3, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1
    }
  }

  /** Soften the seam where one kind of ground meets another. */
  function blendEdges(ctx: CanvasRenderingContext2D, col: number, row: number, x: number, y: number): void {
    const code = codeAt(col, row)
    if (GROUND[code]!.solid) return
    const sides: Array<[number, number, number, number, number, number]> = [
      [col - 1, row, x, y, 7, TILE],
      [col + 1, row, x + TILE - 7, y, 7, TILE],
      [col, row - 1, x, y, TILE, 7],
      [col, row + 1, x, y + TILE - 7, TILE, 7],
    ]
    for (const [nc, nr, rx, ry, rw, rh] of sides) {
      const other = codeAt(nc, nr)
      if (other === code || GROUND[other]!.solid) continue
      ctx.globalAlpha = 0.35
      ctx.fillStyle = lookOf(other).base
      ctx.fillRect(rx, ry, rw, rh)
    }
    ctx.globalAlpha = 1
  }

  function paintShadow(ctx: CanvasRenderingContext2D, col: number, row: number, x: number, y: number): void {
    if (!isSolid(col, row)) return
    ctx.fillStyle = 'rgba(0,0,0,0.32)'
    ctx.fillRect(x + 7, y + 9, TILE, TILE)
  }

  function paintSolid(ctx: CanvasRenderingContext2D, col: number, row: number, x: number, y: number): void {
    const code = codeAt(col, row)
    if (!GROUND[code]!.solid) return
    const look = lookOf(code)
    const concrete = GROUND[code]!.char === 'c'
    ctx.fillStyle = look.base
    ctx.fillRect(x, y, TILE, TILE)
    // Bevel only where the mass ends, so a hill of rock reads as one hill.
    const up = codeAt(col, row - 1) === code
    const down = codeAt(col, row + 1) === code
    const left = codeAt(col - 1, row) === code
    const right = codeAt(col + 1, row) === code
    ctx.fillStyle = look.light
    if (!up) ctx.fillRect(x, y, TILE, 5)
    if (!left) ctx.fillRect(x, y, 5, TILE)
    ctx.fillStyle = look.dark
    if (!down) ctx.fillRect(x, y + TILE - 6, TILE, 6)
    if (!right) ctx.fillRect(x + TILE - 6, y, 6, TILE)
    if (concrete) {
      ctx.strokeStyle = 'rgba(0,0,0,0.18)'
      ctx.lineWidth = 1
      ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1)
      if ((col + row) % 2 === 0) {
        ctx.fillStyle = 'rgba(240,200,40,0.55)'
        ctx.fillRect(x + 6, y + TILE / 2 - 3, TILE - 12, 6)
      }
    } else {
      for (let k = 0; k < 7; k += 1) {
        ctx.fillStyle = hash(col, row, k + 40) < 0.5 ? look.dark : look.light
        const sx = x + 4 + hash(col, row, k + 50) * (TILE - 10)
        const sy = y + 4 + hash(col, row, k + 60) * (TILE - 10)
        ctx.fillRect(sx, sy, 3 + hash(col, row, k) * 5, 2 + hash(col, row, k + 1) * 4)
      }
    }
  }

  function paintChunk(cx: number, cy: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas')
    canvas.width = CHUNK
    canvas.height = CHUNK
    const ctx = canvas.getContext('2d')!
    const c0 = cx * CHUNK_TILES
    const r0 = cy * CHUNK_TILES
    // Each layer reads one tile past the chunk, so shadows and edges cross seams.
    for (let row = r0 - 1; row <= r0 + CHUNK_TILES; row += 1) {
      for (let col = c0 - 1; col <= c0 + CHUNK_TILES; col += 1) paintGround(ctx, col, row, (col - c0) * TILE, (row - r0) * TILE)
    }
    for (let row = r0 - 1; row <= r0 + CHUNK_TILES; row += 1) {
      for (let col = c0 - 1; col <= c0 + CHUNK_TILES; col += 1) blendEdges(ctx, col, row, (col - c0) * TILE, (row - r0) * TILE)
    }
    for (let row = r0 - 1; row <= r0 + CHUNK_TILES; row += 1) {
      for (let col = c0 - 1; col <= c0 + CHUNK_TILES; col += 1) paintShadow(ctx, col, row, (col - c0) * TILE, (row - r0) * TILE)
    }
    for (let row = r0 - 1; row <= r0 + CHUNK_TILES; row += 1) {
      for (let col = c0 - 1; col <= c0 + CHUNK_TILES; col += 1) paintSolid(ctx, col, row, (col - c0) * TILE, (row - r0) * TILE)
    }
    return canvas
  }

  function chunk(cx: number, cy: number, budget: { paints: number } | null): HTMLCanvasElement | null {
    const key = cy * chunkCols + cx
    const found = chunks.get(key)
    if (found) {
      // Most recently used last, so the oldest is first to go.
      chunks.delete(key)
      chunks.set(key, found)
      return found
    }
    if (budget && budget.paints <= 0) return null
    if (budget) budget.paints -= 1
    const painted = paintChunk(cx, cy)
    chunks.set(key, painted)
    while (chunks.size > MAX_CHUNKS) chunks.delete(chunks.keys().next().value!)
    return painted
  }

  const map = document.createElement('canvas')
  map.width = world.cols
  map.height = world.rows
  const mapCtx = map.getContext('2d')!
  for (let row = 0; row < world.rows; row += 1) {
    for (let col = 0; col < world.cols; col += 1) {
      mapCtx.fillStyle = tileColour(world.cells[row * world.cols + col]!)
      mapCtx.fillRect(col, row, 1, 1)
    }
  }

  return {
    map,
    draw(ctx, x0, y0, x1, y1, budget) {
      const cx0 = Math.max(0, Math.floor(x0 / CHUNK))
      const cy0 = Math.max(0, Math.floor(y0 / CHUNK))
      const cx1 = Math.min(chunkCols - 1, Math.floor(x1 / CHUNK))
      const cy1 = Math.min(chunkRows - 1, Math.floor(y1 / CHUNK))
      for (let cy = cy0; cy <= cy1; cy += 1) {
        for (let cx = cx0; cx <= cx1; cx += 1) {
          const canvas = chunk(cx, cy, budget)
          if (canvas) ctx.drawImage(canvas, cx * CHUNK, cy * CHUNK)
          else {
            // Not painted yet: the minimap's colours, stretched, for a frame or two.
            ctx.imageSmoothingEnabled = false
            ctx.drawImage(map, cx * CHUNK_TILES, cy * CHUNK_TILES, CHUNK_TILES, CHUNK_TILES, cx * CHUNK, cy * CHUNK, CHUNK, CHUNK)
            ctx.imageSmoothingEnabled = true
          }
        }
      }
    },
    warm(x, y, radius) {
      const cx0 = Math.max(0, Math.floor((x - radius) / CHUNK))
      const cy0 = Math.max(0, Math.floor((y - radius) / CHUNK))
      const cx1 = Math.min(chunkCols - 1, Math.floor((x + radius) / CHUNK))
      const cy1 = Math.min(chunkRows - 1, Math.floor((y + radius) / CHUNK))
      for (let cy = cy0; cy <= cy1; cy += 1) for (let cx = cx0; cx <= cx1; cx += 1) chunk(cx, cy, null)
    },
  }
}
