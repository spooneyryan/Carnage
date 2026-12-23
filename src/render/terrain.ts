// The ground, painted once and kept.
//
// An arena is thousands of pixels on a side, far too big for one canvas, so
// it is painted in chunks of twelve tiles as the camera first sees them and
// kept while there is room: GameBase's chunked layer, which this game is
// where it came from. What is here is how the ground looks, for a picture
// with shadows and soft edges that cross tile boundaries. Every speck of
// texture comes from a hash of its position, so the ground looks the same on
// every visit and on both players' screens.

import { createChunkedLayer } from '@ccllc/arcade/render'
import { GROUND, TILE, type ArenaWorld } from '../sim/index.js'
import { neon } from './skin.js'
import { createNeonPasses, neonTileColour } from './terrain-neon.js'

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
  return neon() ? neonTileColour(code) : lookOf(code).base
}

export interface Terrain {
  /** Draw the visible part of the arena; `ctx` is already in world space. */
  draw(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, budget: { paints: number }): void
  /** Paint the chunks round a point now, before anyone is looking. */
  warm(x: number, y: number, radius: number): void
  /** A small picture of the whole arena, one pixel a tile. */
  readonly map: HTMLCanvasElement
}

/** Paints one square of ground, in world coordinates, onto whatever transform `ctx` has. */
export type GroundPainter = (ctx: CanvasRenderingContext2D, x: number, y: number, size: number) => void

/**
 * The ground painter on its own, for a picture of the arena that is not the
 * game's camera: the editor's preview. It reads `world.cells` as it paints,
 * so a caller that changes cells in place repaints what changed and no more.
 * It paints in the skin that is on when it is made (skin.ts): after a change
 * of skin, make another.
 */
export function createGroundPainter(world: Pick<ArenaWorld, 'cols' | 'rows' | 'cells'> & { wrap?: boolean; wrapsX?: boolean; wrapsY?: boolean }): GroundPainter {

  const codeAt = (col: number, row: number): number => {
    // Past an edge of a wraparound arena is its far side, so shadows and soft edges cross the seam.
    if (world.wrap && world.wrapsX !== false) col = ((col % world.cols) + world.cols) % world.cols
    if (world.wrap && world.wrapsY !== false) row = ((row % world.rows) + world.rows) % world.rows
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

  /** One chunk, in world coordinates: the layer has put its translation on `ctx`. */
  function paintChunk(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
    const c0 = Math.floor(x / TILE)
    const r0 = Math.floor(y / TILE)
    const n = Math.ceil(size / TILE)
    // Each layer reads one tile past the chunk, so shadows and edges cross seams.
    const each = (paint: (ctx: CanvasRenderingContext2D, col: number, row: number, x: number, y: number) => void): void => {
      for (let row = r0 - 1; row <= r0 + n; row += 1) {
        for (let col = c0 - 1; col <= c0 + n; col += 1) paint(ctx, col, row, col * TILE, row * TILE)
      }
    }
    for (const pass of passes) each(pass)
  }

  // The neon skin has the same four passes, of its own (terrain-neon.ts).
  const passes = neon() ? createNeonPasses(codeAt, hash) : [paintGround, blendEdges, paintShadow, paintSolid]
  return paintChunk
}

export function createTerrain(world: ArenaWorld): Terrain {
  const paintChunk = createGroundPainter(world)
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

  const layer = createChunkedLayer({
    width: world.cols * TILE,
    height: world.rows * TILE,
    chunkSize: CHUNK,
    maxChunks: MAX_CHUNKS,
    paintChunk,
    // Not painted yet: the minimap's colours, stretched, for a frame or two.
    placeholder(ctx, x, y) {
      const col = x / TILE
      const row = y / TILE
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(map, col, row, CHUNK_TILES, CHUNK_TILES, x, y, CHUNK, CHUNK)
      ctx.imageSmoothingEnabled = true
    },
    createCanvas(width, height) {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      return canvas
    },
  })

  // Far out (the whole-arena view, the menu's arena box) every chunk is on
  // screen at once, more than the layer keeps, so it would paint the same
  // chunks over and over. Instead: one small picture of the whole arena,
  // painted once a few chunks a frame, the minimap's colours until then.
  const farScale = Math.min(0.25, 2048 / (Math.max(world.cols, world.rows) * TILE))
  let far: HTMLCanvasElement | null = null
  let farCtx: CanvasRenderingContext2D | null = null
  const farTodo: number[] = []
  const across = Math.ceil(world.cols / CHUNK_TILES)

  function farPicture(): HTMLCanvasElement {
    if (far) return far
    far = document.createElement('canvas')
    far.width = Math.max(1, Math.round(world.cols * TILE * farScale))
    far.height = Math.max(1, Math.round(world.rows * TILE * farScale))
    farCtx = far.getContext('2d')!
    farCtx.drawImage(map, 0, 0, far.width, far.height)
    for (let i = across * Math.ceil(world.rows / CHUNK_TILES) - 1; i >= 0; i -= 1) farTodo.push(i)
    return far
  }

  function paintFar(budget: { paints: number }): void {
    while (farTodo.length > 0 && budget.paints > 0 && farCtx) {
      const id = farTodo.pop()!
      const x = (id % across) * CHUNK
      const y = Math.floor(id / across) * CHUNK
      farCtx.save()
      farCtx.setTransform(farScale, 0, 0, farScale, 0, 0)
      farCtx.beginPath()
      farCtx.rect(x, y, CHUNK, CHUNK)
      farCtx.clip()
      paintChunk(farCtx, x, y, CHUNK)
      farCtx.restore()
      budget.paints -= 1
    }
  }

  return {
    map,
    draw(ctx, x0, y0, x1, y1, budget) {
      // Device pixels per world pixel, as the camera has set ctx.
      const t = ctx.getTransform()
      if (Math.hypot(t.a, t.b) < farScale * 1.25) {
        const picture = farPicture()
        paintFar(budget)
        const width = world.cols * TILE
        const height = world.rows * TILE
        if (t.b === 0 && t.c === 0 && t.a > 0 && t.d > 0) {
          // Its edges on whole device pixels, as the chunked layer's are. A wraparound arena is drawn again beside
          // itself, and an edge that fell part-way across a pixel would let what is behind show through as a line.
          const left = Math.round(t.e)
          const top = Math.round(t.f)
          ctx.save()
          ctx.setTransform(1, 0, 0, 1, 0, 0)
          ctx.drawImage(picture, left, top, Math.round(t.e + width * t.a) - left, Math.round(t.f + height * t.d) - top)
          ctx.restore()
        } else ctx.drawImage(picture, 0, 0, width, height)
        return
      }
      layer.draw(ctx, x0, y0, x1, y1, budget)
    },
    warm(x, y, radius) {
      layer.warm(x - radius, y - radius, x + radius, y + radius)
    },
  }
}
