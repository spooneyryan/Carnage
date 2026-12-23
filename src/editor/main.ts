// THE ARENA EDITOR. Paint ground, rock and concrete onto a grid of 40-pixel
// tiles; place the two cars' starts, the weapon and gas spots and the
// shrines; check it; drive it. Saved arenas sit on GameBase's document shelf
// (`createDocumentSession` over the format and library in ../store.ts), so
// naming, saving, copies, files, share links, the crash draft and the undo
// window on delete all behave as they do in every GameBase editor.
//
// The page holds the arena as a byte per tile while you paint, and turns it
// back into the saved form (a run-length string per row) at the end of each
// stroke: that is the moment it becomes an undo step and a draft.

import { createDocumentSession, createHistory, type DocumentSession } from '@ccllc/arcade/core'
import {
  BUILTIN_ARENAS,
  generateArena,
  BASE_RADIUS,
  GROUND,
  PAD_RADIUS,
  MAX_COLS,
  MAX_ROWS,
  GATE_RADIUS,
  MIN_COLS,
  MIN_ROWS,
  RAMP_LENGTH,
  RAMP_WIDTH,
  TILE,
  blankArena,
  decodeGround,
  defaultRules,
  encodeGround,
  groundIndex,
  normalizeArena,
  type ArenaDoc,
  type Spot,
  type SpotKind,
} from '../sim/index.js'
import { arenaFormat, arenaLibrary, preferences, saveTestArena, type ArenaFile } from '../store.js'
import { normalizeSkin, setSkin } from '../render/skin.js'
import { LIVERIES } from '../render/art.js'
import { CHUNK_TILES, createGroundPainter, type GroundPainter } from '../render/terrain.js'
import {
  MIRRORS,
  arenaProblems,
  brushCells,
  ellipseCells,
  fillCells,
  lineCells,
  mirrorCells,
  mirrorPoint,
  mirrorStart,
  patchCount,
  rectCells,
  wrapDegrees,
  type Mirror,
} from './paint.js'
import './editor.css'

// The editor wears the skin the game is set to, so "Look" shows the arena as it will be played.
setSkin(normalizeSkin(preferences.get('skin')))
document.body.dataset.skin = normalizeSkin(preferences.get('skin'))

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id)
  if (!el) throw new Error(`The editor page is missing #${id}`)
  return el as T
}

// -- tools -----------------------------------------------------------------------

type Tool = 'brush' | 'line' | 'rect' | 'ellipse' | 'fill' | 'pick' | 'car1' | 'car2' | 'power' | 'gas' | 'shrine' | 'token' | 'crate' | 'base1' | 'base2' | 'pad' | 'barrel' | 'zipper' | 'ramp' | 'gate' | 'erase'
const SPOT_TOOLS: readonly Tool[] = ['power', 'gas', 'shrine', 'token', 'crate', 'base1', 'base2', 'pad', 'barrel', 'gate']
/** Spots that point somewhere: placed with a click, aimed with a drag, as a car's start is. */
const AIMED_TOOLS: readonly Tool[] = ['zipper', 'ramp']
/** How long and wide each is on the ground, to draw it to size. */
const AIMED_SIZE: Record<string, [number, number]> = { zipper: [72, 64], ramp: [RAMP_LENGTH, RAMP_WIDTH] }

const TOOLS: ReadonlyArray<{ id: Tool; label: string; key: string }> = [
  { id: 'brush', label: 'Brush', key: 'b' },
  { id: 'line', label: 'Line', key: 'l' },
  { id: 'rect', label: 'Rectangle', key: 'r' },
  { id: 'ellipse', label: 'Ellipse', key: 'e' },
  { id: 'fill', label: 'Fill', key: 'f' },
  { id: 'pick', label: 'Pick ground', key: 'i' },
  { id: 'car1', label: 'Car 1 start', key: '1' },
  { id: 'car2', label: 'Car 2 start', key: '2' },
  { id: 'power', label: 'Weapon spot', key: 'w' },
  { id: 'gas', label: 'Gas spot', key: 'g' },
  { id: 'shrine', label: 'Shrine', key: 's' },
  { id: 'token', label: 'Token spot', key: 't' },
  { id: 'crate', label: 'Crate spot', key: 'c' },
  { id: 'base1', label: 'Red base', key: '3' },
  { id: 'base2', label: 'Blue base', key: '4' },
  { id: 'pad', label: 'Control pad', key: 'p' },
  { id: 'barrel', label: 'Barrel', key: 'k' },
  { id: 'zipper', label: 'Zipper', key: 'z' },
  { id: 'ramp', label: 'Ramp', key: 'j' },
  { id: 'gate', label: 'Trial gate', key: 'o' },
  { id: 'erase', label: 'Remove spots', key: 'x' },
]

const SPOT_STYLE: Record<SpotKind, { fill: string; letter: string }> = {
  power: { fill: '#ffb23c', letter: 'W' },
  gas: { fill: '#e0453a', letter: 'G' },
  shrine: { fill: '#d77cff', letter: '★' },
  token: { fill: '#ffcf3c', letter: 'T' },
  crate: { fill: '#a5743f', letter: 'C' },
  base1: { fill: '#e0453a', letter: 'B' },
  base2: { fill: '#3a8ee0', letter: 'B' },
  pad: { fill: '#9c968c', letter: 'P' },
  barrel: { fill: '#d8402c', letter: 'K' },
  zipper: { fill: '#ffd23c', letter: '»' },
  ramp: { fill: '#f08a2c', letter: '▲' },
  gate: { fill: '#3cd0c0', letter: '1' },
}

/** Rings drawn round the spots that cover ground: the reach of a base, a pad. */
const SPOT_RING: Partial<Record<SpotKind, number>> = { base1: BASE_RADIUS, base2: BASE_RADIUS, pad: PAD_RADIUS, barrel: defaultRules().barrelRadius, gate: GATE_RADIUS }

/** The way the last zipper and the last ramp were aimed: the next one starts out the same. */
const lastAim: Record<string, number> = { zipper: 0, ramp: 0 }

const MAX_SPOTS = 200

let tool: Tool = 'brush'
let lastPaintTool: Tool = 'brush'
let ground = groundIndex('#')
let size = 3
let filled = true
let mirror: Mirror = 'none'

// -- the document ------------------------------------------------------------------

const fileOf = (doc: ArenaDoc): ArenaFile => arenaFormat.create(normalizeArena(doc))

const session: DocumentSession<ArenaFile> = createDocumentSession<ArenaFile>({
  format: arenaFormat,
  library: arenaLibrary,
  blank: () => fileOf(blankArena('Untitled arena')),
  nameOf: (doc) => doc.name,
  withName: (doc, name) => ({ ...doc, name }),
})
const history = createHistory<ArenaFile>({ limit: 120 })

/** The arena being painted, a byte per tile. The truth between strokes is the session's document. */
let cols = 150
let rows = 100
let cells: Uint8Array = new Uint8Array(cols * rows)
let spawns: ArenaDoc['spawns'] = []
let spots: Spot[] = []

/** One pixel per tile, drawn scaled up. */
const tiles = document.createElement('canvas')
const tilesCtx = tiles.getContext('2d')!

function currentDoc(): ArenaDoc {
  const doc = session.state.doc
  return { name: doc.name, cols, rows, base: doc.base, ground: encodeGround(cells, cols, rows), spawns: structuredClone(spawns), spots: structuredClone(spots) }
}

/** Take a document in: after New, Open, Import, a share link, undo or redo. */
function adopt(doc: ArenaDoc, resetHistory: boolean): void {
  cols = doc.cols
  rows = doc.rows
  const was = { cols, rows, cells }
  cells = decodeGround(doc)
  spawns = structuredClone(doc.spawns)
  spots = structuredClone(doc.spots)
  tiles.width = cols
  tiles.height = rows
  for (let i = 0; i < cells.length; i += 1) paintPixel(i % cols, Math.floor(i / cols), cells[i]!)
  // The game's look: all of it again for a new size, only what changed for an undo.
  if (was.cols !== cols || was.rows !== rows) resetLook()
  else {
    lookPaint = lookOn ? createGroundPainter({ cols, rows, cells }) : null
    for (let i = 0; i < cells.length; i += 1) if (cells[i] !== was.cells[i]) markLook(i % cols, Math.floor(i / cols))
  }
  if (resetHistory) {
    history.reset(fileOf(doc))
    fit()
  }
  $<HTMLInputElement>('cols').value = String(cols)
  $<HTMLInputElement>('rows').value = String(rows)
  $<HTMLSelectElement>('base').value = doc.base
  refreshChrome()
  scheduleChecks()
  draw()
}

/** The end of a stroke: one undo step, and the session's draft. */
function commit(): void {
  const file = fileOf(currentDoc())
  history.commit(file)
  session.update(file)
  refreshChrome()
  scheduleChecks()
}

function paintPixel(col: number, row: number, code: number): void {
  tilesCtx.fillStyle = GROUND[code]!.colour
  tilesCtx.fillRect(col, row, 1, 1)
}

function setCells(list: Array<[number, number]>, code: number): void {
  for (const [c0, r0] of list) {
    for (const [c, r] of mirrorCells(c0, r0, cols, rows, mirror)) {
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue
      const i = r * cols + c
      if (cells[i] === code) continue
      cells[i] = code
      paintPixel(c, r, code)
      markLook(c, r)
    }
  }
}

// -- the game's look -----------------------------------------------------------------------
//
// A toggle to see the ground as the game paints it (render/terrain.ts) rather
// than a flat colour a tile. Painted with the game's own painter into one
// canvas at up to 16 pixels a tile, a chunk at a time as the tiles under it
// change, a few chunks a frame.

const LOOK_SIDE = 4096
const look = document.createElement('canvas')
const lookCtx = look.getContext('2d')!
let lookOn = false
let lookPx = 16
let lookPaint: GroundPainter | null = null
/** Chunks waiting to be painted, as row * chunk columns + column. */
const lookDirty = new Set<number>()
const lookCols = (): number => Math.ceil(cols / CHUNK_TILES)

/** Everything again: turned on, or a new size. */
function resetLook(): void {
  lookDirty.clear()
  if (!lookOn) {
    lookPaint = null
    look.width = 1
    look.height = 1
    return
  }
  lookPx = Math.max(2, Math.min(16, Math.floor(LOOK_SIDE / Math.max(cols, rows))))
  look.width = cols * lookPx
  look.height = rows * lookPx
  lookPaint = createGroundPainter({ cols, rows, cells })
  const n = lookCols() * Math.ceil(rows / CHUNK_TILES)
  for (let i = 0; i < n; i += 1) lookDirty.add(i)
}

/** A tile changed: its chunk, and any neighbour its shadow or edge reaches. */
function markLook(col: number, row: number): void {
  if (!lookOn) return
  const across = lookCols()
  const down = Math.ceil(rows / CHUNK_TILES)
  for (let r = row - 1; r <= row + 1; r += 1) {
    for (let c = col - 1; c <= col + 1; c += 1) {
      const cc = Math.floor(c / CHUNK_TILES)
      const cr = Math.floor(r / CHUNK_TILES)
      if (cc >= 0 && cr >= 0 && cc < across && cr < down) lookDirty.add(cr * across + cc)
    }
  }
}

/** Paint waiting chunks for up to `ms`; whether any are left. */
function freshenLook(ms: number): boolean {
  if (!lookPaint) return false
  const start = performance.now()
  const across = lookCols()
  const side = CHUNK_TILES * TILE
  const k = lookPx / TILE
  for (const id of lookDirty) {
    lookDirty.delete(id)
    const x = (id % across) * side
    const y = Math.floor(id / across) * side
    lookCtx.save()
    lookCtx.setTransform(k, 0, 0, k, 0, 0)
    lookCtx.beginPath()
    lookCtx.rect(x, y, side, side)
    lookCtx.clip()
    lookPaint(lookCtx, x, y, side)
    lookCtx.restore()
    if (performance.now() - start > ms) break
  }
  return lookDirty.size > 0
}

function setLook(on: boolean): void {
  lookOn = on
  $<HTMLInputElement>('game-look').checked = on
  resetLook()
  draw()
}

// -- the view ---------------------------------------------------------------------------

const board = $<HTMLCanvasElement>('board')
const ctx = board.getContext('2d')!
const stage = $('stage')
/** Screen pixels per tile, and where the arena's corner is on screen (CSS pixels). */
const view = { scale: 6, ox: 0, oy: 0 }
let dpr = 1

function resizeBoard(): void {
  dpr = Math.min(2, window.devicePixelRatio || 1)
  const w = stage.clientWidth
  const h = stage.clientHeight
  board.width = Math.max(1, Math.round(w * dpr))
  board.height = Math.max(1, Math.round(h * dpr))
  board.style.width = `${w}px`
  board.style.height = `${h}px`
  draw()
}
new ResizeObserver(resizeBoard).observe(stage)

function fit(): void {
  const w = stage.clientWidth || 800
  const h = stage.clientHeight || 600
  view.scale = Math.max(1, Math.min((w - 40) / cols, (h - 40) / rows))
  view.ox = (w - cols * view.scale) / 2
  view.oy = (h - rows * view.scale) / 2
  draw()
}

function zoomAt(factor: number, sx: number, sy: number): void {
  const next = Math.min(48, Math.max(1, view.scale * factor))
  const k = next / view.scale
  view.ox = sx - (sx - view.ox) * k
  view.oy = sy - (sy - view.oy) * k
  view.scale = next
  draw()
}

/** A pointer in CSS pixels on the board, in world pixels. */
function toWorld(sx: number, sy: number): { x: number; y: number; col: number; row: number } {
  const col = (sx - view.ox) / view.scale
  const row = (sy - view.oy) / view.scale
  return { x: col * TILE, y: row * TILE, col: Math.floor(col), row: Math.floor(row) }
}

let drawQueued = false
function draw(): void {
  if (drawQueued) return
  drawQueued = true
  requestAnimationFrame(() => {
    drawQueued = false
    paint()
  })
}

function paint(): void {
  const w = board.width / dpr
  const h = board.height / dpr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = '#0b0806'
  ctx.fillRect(0, 0, w, h)
  ctx.imageSmoothingEnabled = false
  const s = view.scale
  ctx.drawImage(tiles, view.ox, view.oy, cols * s, rows * s)
  if (lookOn) {
    if (freshenLook(12)) draw()
    // Over the flat tiles, which show through any chunk not painted yet.
    ctx.imageSmoothingEnabled = s < lookPx
    ctx.drawImage(look, view.ox, view.oy, cols * s, rows * s)
    ctx.imageSmoothingEnabled = false
  }

  // Shape preview while dragging.
  if (drag && (drag.tool === 'line' || drag.tool === 'rect' || drag.tool === 'ellipse')) {
    ctx.fillStyle = GROUND[ground]!.colour
    ctx.globalAlpha = 0.75
    for (const [c0, r0] of shapeCells(drag.tool, drag.startCol, drag.startRow, drag.col, drag.row)) {
      for (const [c, r] of mirrorCells(c0, r0, cols, rows, mirror)) ctx.fillRect(view.ox + c * s, view.oy + r * s, s, s)
    }
    ctx.globalAlpha = 1
  }

  // Grid, once tiles are big enough to see.
  if (s >= 8) {
    ctx.strokeStyle = 'rgba(0,0,0,0.18)'
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let c = 0; c <= cols; c += 1) {
      const x = Math.round(view.ox + c * s) + 0.5
      ctx.moveTo(x, view.oy)
      ctx.lineTo(x, view.oy + rows * s)
    }
    for (let r = 0; r <= rows; r += 1) {
      const y = Math.round(view.oy + r * s) + 0.5
      ctx.moveTo(view.ox, y)
      ctx.lineTo(view.ox + cols * s, y)
    }
    ctx.stroke()
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'
  ctx.lineWidth = 1
  ctx.strokeRect(view.ox - 0.5, view.oy - 0.5, cols * s + 1, rows * s + 1)

  // Spots.
  const unit = s / TILE
  const r = Math.max(5, 0.42 * s)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `700 ${Math.max(8, r * 1.1)}px Bahnschrift, sans-serif`
  for (const spot of spots) {
    const ring = SPOT_RING[spot.kind]
    if (!ring) continue
    ctx.strokeStyle = SPOT_STYLE[spot.kind].fill
    ctx.lineWidth = 2
    ctx.setLineDash([6, 5])
    ctx.beginPath()
    ctx.arc(view.ox + spot.x * unit, view.oy + spot.y * unit, ring * unit, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
  }
  // A zipper and a ramp to size, with an arrow for the way each throws.
  for (const spot of spots) {
    const sized = AIMED_SIZE[spot.kind]
    if (!sized) continue
    ctx.save()
    ctx.translate(view.ox + spot.x * unit, view.oy + spot.y * unit)
    ctx.rotate(((spot.angle ?? 0) * Math.PI) / 180)
    const len = sized[0] * unit
    const wid = sized[1] * unit
    ctx.fillStyle = 'rgba(0,0,0,0.35)'
    ctx.fillRect(-len / 2, -wid / 2, len, wid)
    ctx.strokeStyle = SPOT_STYLE[spot.kind].fill
    ctx.lineWidth = 2
    ctx.strokeRect(-len / 2, -wid / 2, len, wid)
    ctx.fillStyle = SPOT_STYLE[spot.kind].fill
    ctx.beginPath()
    ctx.moveTo(len / 2 + Math.max(8, 0.5 * s), 0)
    ctx.lineTo(len / 2, -wid / 3)
    ctx.lineTo(len / 2, wid / 3)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }
  // Gates are driven through in the order they were laid: each wears its number.
  let gateNumber = 0
  for (const spot of spots) {
    const x = view.ox + spot.x * unit
    const y = view.oy + spot.y * unit
    const style = spot.kind === 'gate' ? { fill: SPOT_STYLE.gate.fill, letter: String((gateNumber += 1)) } : SPOT_STYLE[spot.kind]
    ctx.fillStyle = 'rgba(0,0,0,0.6)'
    ctx.beginPath()
    ctx.arc(x, y, r + 2, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = style.fill
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    if (r >= 7) {
      ctx.fillStyle = '#120c08'
      ctx.fillText(style.letter, x, y + 1)
    }
  }

  // The cars' starts, drawn to size: 68 by 36.
  spawns.slice(0, 2).forEach((spawn, i) => {
    const x = view.ox + spawn.x * unit
    const y = view.oy + spawn.y * unit
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate((spawn.angle * Math.PI) / 180)
    const len = Math.max(18, 68 * unit)
    const wid = Math.max(10, 36 * unit)
    ctx.fillStyle = LIVERIES[i]!
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.roundRect(-len / 2, -wid / 2, len, wid, Math.min(6, wid / 3))
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.moveTo(len / 2 + 2, 0)
    ctx.lineTo(len / 2 - Math.min(10, len / 3), -wid / 3)
    ctx.lineTo(len / 2 - Math.min(10, len / 3), wid / 3)
    ctx.closePath()
    ctx.fill()
    ctx.rotate(-(spawn.angle * Math.PI) / 180)
    ctx.fillStyle = '#fff'
    ctx.font = `800 ${Math.max(10, wid * 0.7)}px Bahnschrift, sans-serif`
    ctx.fillText(String(i + 1), 0, 1)
    ctx.restore()
  })

  // The brush under the pointer.
  if (hover && !drag && (tool === 'brush' || tool === 'line' || tool === 'rect' || tool === 'ellipse' || tool === 'fill')) {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'
    ctx.lineWidth = 1
    const list = tool === 'brush' || tool === 'line' ? brushCells(hover.col, hover.row, size) : [[hover.col, hover.row] as [number, number]]
    for (const [c, rr] of list) ctx.strokeRect(view.ox + c * s + 0.5, view.oy + rr * s + 0.5, s - 1, s - 1)
  }

  // A check pointed at.
  if (flash) {
    ctx.strokeStyle = '#ff3b2f'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(view.ox + flash.x * unit, view.oy + flash.y * unit, Math.max(16, s * 2), 0, Math.PI * 2)
    ctx.stroke()
  }
}

// -- pointer -------------------------------------------------------------------------------

interface Drag {
  tool: Tool
  /** The zipper or ramp being aimed, and its twin under a mirror. */
  aimed?: Spot[]
  startCol: number
  startRow: number
  col: number
  row: number
  startX: number
  startY: number
}

let drag: Drag | null = null
let pan: { sx: number; sy: number; ox: number; oy: number } | null = null
let hover: { col: number; row: number } | null = null
let spaceHeld = false
let flash: { x: number; y: number } | null = null

function shapeCells(kind: Tool, c0: number, r0: number, c1: number, r1: number): Array<[number, number]> {
  if (kind === 'rect') return rectCells(c0, r0, c1, r1, filled)
  if (kind === 'ellipse') return ellipseCells(c0, r0, c1, r1, filled)
  return lineCells(c0, r0, c1, r1).flatMap(([c, r]) => brushCells(c, r, size))
}

function local(event: PointerEvent | WheelEvent): { sx: number; sy: number } {
  const rect = board.getBoundingClientRect()
  return { sx: event.clientX - rect.left, sy: event.clientY - rect.top }
}

const snapSpot = (v: number): number => (Math.floor(v / TILE) + 0.5) * TILE

board.addEventListener('contextmenu', (e) => e.preventDefault())

board.addEventListener('pointerdown', (event) => {
  board.setPointerCapture(event.pointerId)
  const { sx, sy } = local(event)
  flash = null
  if (event.button === 1 || event.button === 2 || spaceHeld) {
    pan = { sx, sy, ox: view.ox, oy: view.oy }
    board.classList.add('panning')
    return
  }
  if (event.button !== 0) return
  const at = toWorld(sx, sy)
  const use: Tool = event.altKey ? 'pick' : tool
  const inside = at.col >= 0 && at.row >= 0 && at.col < cols && at.row < rows

  if (use === 'pick') {
    if (inside) chooseGround(cells[at.row * cols + at.col]!)
    if (tool === 'pick') chooseTool(lastPaintTool)
    return
  }
  if (use === 'fill') {
    if (inside) {
      setCells(fillCells(cells, cols, rows, at.col, at.row), ground)
      commit()
      draw()
    }
    return
  }
  if (use === 'base1' || use === 'base2') {
    if (!inside) return
    placeBase(use, snapSpot(at.x), snapSpot(at.y))
    commit()
    draw()
    return
  }
  if (SPOT_TOOLS.includes(use)) {
    if (!inside) return
    addSpots(use as SpotKind, snapSpot(at.x), snapSpot(at.y))
    commit()
    draw()
    return
  }
  if (AIMED_TOOLS.includes(use)) {
    if (!inside) return
    const x = snapSpot(at.x)
    const y = snapSpot(at.y)
    drag = { tool: use, aimed: placeAimed(use as SpotKind, x, y, lastAim[use] ?? 0), startCol: at.col, startRow: at.row, col: at.col, row: at.row, startX: x, startY: y }
    draw()
    return
  }
  if (use === 'erase') {
    eraseSpots(at.x, at.y)
    drag = { tool: use, startCol: at.col, startRow: at.row, col: at.col, row: at.row, startX: at.x, startY: at.y }
    draw()
    return
  }
  if (use === 'car1' || use === 'car2') {
    if (!inside) return
    const seat = use === 'car1' ? 0 : 1
    const x = Math.round(at.x / 10) * 10
    const y = Math.round(at.y / 10) * 10
    placeStart(seat, x, y, spawns[seat]?.angle ?? (seat === 0 ? 0 : 180))
    drag = { tool: use, startCol: at.col, startRow: at.row, col: at.col, row: at.row, startX: x, startY: y }
    draw()
    return
  }
  drag = { tool: use, startCol: at.col, startRow: at.row, col: at.col, row: at.row, startX: at.x, startY: at.y }
  if (use === 'brush') setCells(brushCells(at.col, at.row, size), ground)
  draw()
})

board.addEventListener('pointermove', (event) => {
  const { sx, sy } = local(event)
  if (pan) {
    view.ox = pan.ox + sx - pan.sx
    view.oy = pan.oy + sy - pan.sy
    draw()
    return
  }
  const at = toWorld(sx, sy)
  hover = { col: at.col, row: at.row }
  showStatus(at)
  if (!drag) {
    draw()
    return
  }
  if (drag.tool === 'brush') {
    setCells(lineCells(drag.col, drag.row, at.col, at.row).flatMap(([c, r]) => brushCells(c, r, size)), ground)
  } else if (drag.tool === 'erase') {
    eraseSpots(at.x, at.y)
  } else if (drag.aimed) {
    const dx = at.x - drag.startX
    const dy = at.y - drag.startY
    if (Math.hypot(dx, dy) > TILE * 0.6) {
      const angle = wrapDegrees(Math.round(((Math.atan2(dy, dx) * 180) / Math.PI) / 15) * 15)
      lastAim[drag.tool] = angle
      aimSpots(drag.aimed, angle)
    }
  } else if (drag.tool === 'car1' || drag.tool === 'car2') {
    const dx = at.x - drag.startX
    const dy = at.y - drag.startY
    if (Math.hypot(dx, dy) > TILE * 0.6) {
      const seat = drag.tool === 'car1' ? 0 : 1
      // Snapped to 15 degrees: a start is aimed, not fiddled with.
      const angle = Math.round(((Math.atan2(dy, dx) * 180) / Math.PI) / 15) * 15
      placeStart(seat, drag.startX, drag.startY, angle)
    }
  }
  drag.col = at.col
  drag.row = at.row
  draw()
})

function endPointer(): void {
  if (pan) {
    pan = null
    board.classList.remove('panning')
    return
  }
  if (!drag) return
  const done = drag
  drag = null
  if (done.tool === 'line' || done.tool === 'rect' || done.tool === 'ellipse') {
    setCells(shapeCells(done.tool, done.startCol, done.startRow, done.col, done.row), ground)
  }
  commit()
  draw()
}
board.addEventListener('pointerup', endPointer)
board.addEventListener('pointercancel', endPointer)
board.addEventListener('pointerleave', () => {
  hover = null
  draw()
})

board.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault()
    const { sx, sy } = local(event)
    zoomAt(event.deltaY < 0 ? 1.15 : 1 / 1.15, sx, sy)
  },
  { passive: false },
)

function addSpots(kind: SpotKind, x: number, y: number): void {
  for (const [mx, my] of mirrorPoint(x, y, cols * TILE, rows * TILE, mirror)) {
    const px = snapSpot(mx)
    const py = snapSpot(my)
    if (spots.some((s) => Math.abs(s.x - px) < TILE / 2 && Math.abs(s.y - py) < TILE / 2)) continue
    if (spots.length >= MAX_SPOTS) {
      toast(`An arena holds at most ${MAX_SPOTS} spots`)
      return
    }
    spots.push({ kind, x: px, y: py })
  }
}

/**
 * A zipper or a ramp, where one was clicked: any spot already there makes
 * way. Under a mirror its twin lands on the other side, aimed the mirrored
 * way. Returns what was placed, for the drag that aims it.
 */
function placeAimed(kind: SpotKind, x: number, y: number, angle: number): Spot[] {
  const twin = mirrorStart(x, y, angle, cols * TILE, rows * TILE, mirror)
  const wanted: Spot[] = [{ kind, x, y, angle }]
  if (twin) wanted.push({ kind, x: snapSpot(twin.x), y: snapSpot(twin.y), angle: twin.angle })
  const placed: Spot[] = []
  for (const spot of wanted) {
    if (placed.some((p) => p.x === spot.x && p.y === spot.y)) continue
    spots = spots.filter((s) => Math.abs(s.x - spot.x) >= TILE / 2 || Math.abs(s.y - spot.y) >= TILE / 2)
    if (spots.length >= MAX_SPOTS) {
      toast(`An arena holds at most ${MAX_SPOTS} spots`)
      break
    }
    spots.push(spot)
    placed.push(spot)
  }
  return placed
}

/** Turn what a drag is aiming: the spot itself, and its twin the mirrored way. */
function aimSpots(aimed: Spot[], angle: number): void {
  const [first, twin] = aimed
  if (!first) return
  first.angle = angle
  const mirrored = mirrorStart(first.x, first.y, angle, cols * TILE, rows * TILE, mirror)
  if (twin && mirrored) twin.angle = mirrored.angle
}

/** A base is one of a kind: placing it moves it. Under a mirror the other side's lands on the twin. */
function placeBase(kind: 'base1' | 'base2', x: number, y: number): void {
  const other = kind === 'base1' ? 'base2' : 'base1'
  spots = spots.filter((s) => s.kind !== kind)
  spots.push({ kind, x, y })
  const twin = mirrorStart(x, y, 0, cols * TILE, rows * TILE, mirror)
  if (twin) {
    spots = spots.filter((s) => s.kind !== other)
    spots.push({ kind: other, x: snapSpot(twin.x), y: snapSpot(twin.y) })
  }
}

function eraseSpots(x: number, y: number): void {
  const reach = TILE * 0.8
  const before = spots.length
  for (const [mx, my] of mirrorPoint(x, y, cols * TILE, rows * TILE, mirror)) {
    spots = spots.filter((s) => Math.hypot(s.x - mx, s.y - my) > reach)
  }
  if (spots.length !== before) draw()
}

function placeStart(seat: 0 | 1, x: number, y: number, angle: number): void {
  spawns[seat] = { x, y, angle: wrapDegrees(angle) }
  const twin = mirrorStart(x, y, angle, cols * TILE, rows * TILE, mirror)
  if (twin) spawns[1 - seat] = { x: Math.round(twin.x), y: Math.round(twin.y), angle: twin.angle }
}

function showStatus(at: { col: number; row: number }): void {
  const inside = at.col >= 0 && at.row >= 0 && at.col < cols && at.row < rows
  $('status').textContent = inside ? `${at.col}, ${at.row} · ${GROUND[cells[at.row * cols + at.col]!]!.name}` : ''
}

// -- the rail -------------------------------------------------------------------------------

function chooseTool(next: Tool): void {
  tool = next
  if (next === 'brush' || next === 'line' || next === 'rect' || next === 'ellipse' || next === 'fill') lastPaintTool = next
  for (const button of $('tools').querySelectorAll<HTMLButtonElement>('button')) button.setAttribute('aria-pressed', String(button.dataset.tool === next))
  board.dataset.tool = next
  draw()
}

function chooseGround(code: number): void {
  ground = code
  for (const button of $('palette').querySelectorAll<HTMLButtonElement>('button')) button.setAttribute('aria-pressed', String(Number(button.dataset.code) === code))
}

function chooseSize(next: number): void {
  size = Math.min(15, Math.max(1, next))
  $<HTMLInputElement>('size').value = String(size)
  $('size-out').textContent = String(size)
  draw()
}

for (const t of TOOLS) {
  const button = document.createElement('button')
  button.type = 'button'
  button.dataset.tool = t.id
  button.innerHTML = `${t.label} <kbd>${t.key.toUpperCase()}</kbd>`
  button.addEventListener('click', () => chooseTool(t.id))
  $('tools').append(button)
}

GROUND.forEach((kind, code) => {
  const button = document.createElement('button')
  button.type = 'button'
  button.dataset.code = String(code)
  button.title = kind.solid ? `${kind.name}: solid, cars bounce off it` : kind.char === 'p' ? `${kind.name}: a car that drives in is wrecked` : kind.name
  button.innerHTML = `<span class="swatch" style="background:${kind.colour}"></span>${kind.name}`
  button.addEventListener('click', () => {
    chooseGround(code)
    if (tool !== 'brush' && tool !== 'line' && tool !== 'rect' && tool !== 'ellipse' && tool !== 'fill') chooseTool(lastPaintTool)
  })
  $('palette').append(button)
})

for (const select of [$<HTMLSelectElement>('base'), $<HTMLSelectElement>('new-base')]) {
  for (const kind of GROUND) {
    if (kind.solid || kind.char === 'p') continue
    const option = document.createElement('option')
    option.value = kind.char
    option.textContent = kind.name
    select.append(option)
  }
}

for (const m of MIRRORS) {
  const option = document.createElement('option')
  option.value = m.id
  option.textContent = m.label
  $<HTMLSelectElement>('mirror').append(option)
}
$<HTMLInputElement>('game-look').addEventListener('change', (e) => setLook((e.target as HTMLInputElement).checked))
$<HTMLSelectElement>('mirror').addEventListener('change', (e) => {
  mirror = (e.target as HTMLSelectElement).value as Mirror
})
$<HTMLInputElement>('size').addEventListener('input', (e) => chooseSize(Number((e.target as HTMLInputElement).value)))
$<HTMLInputElement>('filled').addEventListener('change', (e) => {
  filled = (e.target as HTMLInputElement).checked
})

$('resize').addEventListener('click', () => {
  const nextCols = Math.round(Math.min(MAX_COLS, Math.max(MIN_COLS, Number($<HTMLInputElement>('cols').value) || cols)))
  const nextRows = Math.round(Math.min(MAX_ROWS, Math.max(MIN_ROWS, Number($<HTMLInputElement>('rows').value) || rows)))
  const base = $<HTMLSelectElement>('base').value
  const fillCode = groundIndex(base)
  const next = new Uint8Array(nextCols * nextRows).fill(fillCode)
  for (let r = 0; r < Math.min(rows, nextRows); r += 1) {
    for (let c = 0; c < Math.min(cols, nextCols); c += 1) next[r * nextCols + c] = cells[r * cols + c]!
  }
  const doc = normalizeArena({
    ...currentDoc(),
    cols: nextCols,
    rows: nextRows,
    base,
    ground: encodeGround(next, nextCols, nextRows),
    // Anything now off the edge is dropped rather than squeezed in.
    spots: spots.filter((s) => s.x < nextCols * TILE && s.y < nextRows * TILE),
  })
  adopt(doc, false)
  fit()
  commit()
})

// A whole arena from the dice, the size of this one and twinned by the
// mirror that is on. One undo step, like a stroke, so the arena it replaced
// is a Ctrl+Z away; press again for another.
$('generate').addEventListener('click', () => {
  const made = generateArena({
    seed: 1 + Math.floor(Math.random() * 0x7fffffff),
    mirror,
    cols,
    rows,
    base: $<HTMLSelectElement>('base').value,
    name: session.state.doc.name,
  })
  const file = fileOf(made)
  history.commit(file)
  session.update(file)
  adopt(file, false)
  const how = mirror === 'none' ? 'not mirrored (the Mirror above is off)' : `mirrored ${MIRRORS.find((m) => m.id === mirror)!.label.toLowerCase()}`
  toast(`A new arena, ${how}. Generate again for another; Undo brings back what was here.`, 5000)
})

$('undo').addEventListener('click', undo)
$('redo').addEventListener('click', redo)
$('fit').addEventListener('click', fit)

function undo(): void {
  const doc = history.undo()
  if (!doc) return
  session.update(doc)
  adopt(doc, false)
}

function redo(): void {
  const doc = history.redo()
  if (!doc) return
  session.update(doc)
  adopt(doc, false)
}

// -- the document bar ----------------------------------------------------------------------

const nameField = $<HTMLInputElement>('name')
nameField.addEventListener('input', () => session.rename(nameField.value))
nameField.addEventListener('change', () => {
  if (!nameField.value.trim()) nameField.value = session.state.name
})

function refreshChrome(): void {
  const state = session.state
  if (document.activeElement !== nameField) nameField.value = state.name
  $('dirty').textContent = !state.id ? (state.dirty ? 'Not saved yet' : '') : state.dirty ? 'Unsaved changes' : 'Saved'
  $<HTMLButtonElement>('undo').disabled = !history.canUndo
  $<HTMLButtonElement>('redo').disabled = !history.canRedo
  document.title = `${state.name}${state.dirty ? ' •' : ''} · Carnage arena editor`
}
session.subscribe(refreshChrome)

/** New, Open and Import refuse while there are unsaved changes; ask, then force. */
function whenClean(action: (force: boolean) => boolean): boolean {
  if (action(false)) return true
  if (!window.confirm('This arena has unsaved changes. Throw them away?')) return false
  return action(true)
}

$('save').addEventListener('click', save)
function save(): void {
  const entry = session.save()
  toast(entry ? `Saved “${entry.name}”` : 'This browser would not keep it. Download it instead.')
  refreshChrome()
}

$('copy').addEventListener('click', () => {
  const entry = session.duplicate()
  if (entry) {
    adopt(session.state.doc, true)
    toast(`Now editing the copy, “${entry.name}”`)
  }
})

$('download').addEventListener('click', () => {
  const name = session.exportFile()
  if (name) toast(`Downloaded ${name}`)
})

$('import').addEventListener('click', () => $<HTMLInputElement>('import-file').click())
$<HTMLInputElement>('import-file').addEventListener('change', async (event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    let opened = await session.importFile(file)
    if (!opened) {
      if (!window.confirm('This arena has unsaved changes. Throw them away?')) return
      opened = await session.importFile(file, { force: true })
    }
    if (opened) {
      adopt(session.state.doc, true)
      toast(`Opened ${file.name}. Save keeps it here.`)
    }
  } catch (error) {
    toast(`${file.name} is not an arena: ${(error as Error).message}`)
  }
})

$('share').addEventListener('click', async () => {
  const link = session.shareLink({ baseUrl: location.origin + location.pathname })
  if (!link) {
    toast('Too big to fit in a link. Download it and send the file instead.')
    return
  }
  try {
    await navigator.clipboard.writeText(link)
    toast('Link copied. Whoever opens it gets this arena in their editor.')
  } catch {
    window.prompt('Copy this link:', link)
  }
})

// -- New and Open --------------------------------------------------------------------------

const newDialog = $<HTMLDialogElement>('new-dialog')
const openDialog = $<HTMLDialogElement>('open-dialog')
for (const dialog of [newDialog, openDialog]) {
  dialog.addEventListener('click', (event) => {
    if ((event.target as HTMLElement).closest('[data-close]') || event.target === dialog) dialog.close()
  })
}

$('new').addEventListener('click', () => {
  $<HTMLInputElement>('new-cols').value = String(cols)
  $<HTMLInputElement>('new-rows').value = String(rows)
  newDialog.showModal()
})

$('new-blank').addEventListener('click', () => {
  const c = Number($<HTMLInputElement>('new-cols').value) || 150
  const r = Number($<HTMLInputElement>('new-rows').value) || 100
  const doc = fileOf(blankArena(arenaLibrary.uniqueName('Untitled arena'), c, r, $<HTMLSelectElement>('new-base').value))
  if (!whenClean((force) => session.openDocument(doc, { force, dirty: false }))) return
  newDialog.close()
  adopt(session.state.doc, true)
})

for (const builtin of BUILTIN_ARENAS) {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = builtin.name
  button.title = builtin.summary
  button.addEventListener('click', () => {
    const doc = fileOf({ ...builtin.make(), name: arenaLibrary.uniqueName(`My ${builtin.name.replace(/^The /, '')}`) })
    if (!whenClean((force) => session.openDocument(doc, { force }))) return
    newDialog.close()
    adopt(session.state.doc, true)
  })
  $('new-builtins').append(button)
}

$('open').addEventListener('click', () => {
  fillOpenList()
  openDialog.showModal()
})

function fillOpenList(): void {
  const list = $('open-list')
  list.replaceChildren()
  const entries = session.entries()
  $('open-empty').hidden = entries.length > 0
  for (const entry of entries) {
    const li = document.createElement('li')
    const label = document.createElement('div')
    label.className = 'open-label'
    label.innerHTML = `<strong></strong><span class="hint"></span>`
    label.querySelector('strong')!.textContent = entry.name
    label.querySelector('span')!.textContent = `${entry.document.cols} × ${entry.document.rows} · ${new Date(entry.savedAt).toLocaleString()}${entry.id === session.state.id ? ' · open now' : ''}`
    const open = button('Open', () => {
      if (!whenClean((force) => session.open(entry.id, { force }))) return
      openDialog.close()
      adopt(session.state.doc, true)
    })
    const rename = button('Rename', () => {
      const name = window.prompt('New name', entry.name)
      if (name && name.trim()) session.renameEntry(entry.id, name.trim())
      fillOpenList()
      refreshChrome()
    })
    const copy = button('Copy', () => {
      session.duplicateEntry(entry.id)
      fillOpenList()
    })
    const remove = button('Delete', () => {
      if (!session.remove(entry.id)) return
      fillOpenList()
      toast(`Deleted “${entry.name}”`, 6000, {
        label: 'Undo',
        run: () => {
          session.undoRemove()
          fillOpenList()
          refreshChrome()
        },
      })
    })
    remove.className = 'danger'
    li.append(label, open, rename, copy, remove)
    list.append(li)
  }
}

function button(text: string, run: () => void): HTMLButtonElement {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = text
  b.addEventListener('click', run)
  return b
}

// -- Test drive ----------------------------------------------------------------------------

/** Where the editor was when it left for a test drive, so it comes back to the same place. */
const RETURN_KEY = 'carnage.editor-return.v1'

$('test').addEventListener('click', () => {
  const doc = currentDoc()
  const problems = arenaProblems(doc).filter((p) => p.level === 'error')
  if (problems.length && !window.confirm(`${problems.map((p) => p.text).join('\n')}\n\nDrive it anyway?`)) return
  saveTestArena(doc)
  try {
    sessionStorage.setItem(RETURN_KEY, JSON.stringify({ id: session.state.id, doc: fileOf(doc), dirty: session.state.dirty }))
  } catch {
    // Without it the crash draft still brings the work back.
  }
  releaseGuard()
  location.href = '../?test=1'
})

// -- checks ------------------------------------------------------------------------------------

let checkTimer = 0
function scheduleChecks(): void {
  window.clearTimeout(checkTimer)
  checkTimer = window.setTimeout(runChecks, 250)
}

function runChecks(): void {
  const doc = currentDoc()
  const problems = arenaProblems(doc)
  const list = $('problems')
  list.replaceChildren()
  if (!problems.length) {
    const li = document.createElement('li')
    li.className = 'ok'
    li.textContent = 'Ready to drive'
    list.append(li)
  }
  for (const problem of problems) {
    const li = document.createElement('li')
    li.className = problem.level
    li.textContent = problem.text
    if (problem.x !== undefined && problem.y !== undefined) {
      li.classList.add('clickable')
      li.title = 'Show me'
      li.addEventListener('click', () => {
        const w = stage.clientWidth
        const h = stage.clientHeight
        view.scale = Math.max(view.scale, 8)
        view.ox = w / 2 - (problem.x! / TILE) * view.scale
        view.oy = h / 2 - (problem.y! / TILE) * view.scale
        flash = { x: problem.x!, y: problem.y! }
        draw()
      })
    }
    list.append(li)
  }
  const count = (kind: SpotKind) => spots.filter((s) => s.kind === kind).length
  const patches = patchCount(doc)
  $('counts').textContent =
    `${cols} × ${rows} tiles, ${cols * TILE} × ${rows * TILE} pixels · ` +
    `${count('power')} weapon, ${count('gas')} gas, ${count('shrine')} shrine spots · ` +
    `${count('token')} token, ${count('crate')} crate, ${count('pad')} pad spots, ${count('base1') + count('base2')} of 2 bases, ${count('barrel')} barrels · ` +
    `${patches.used} patches of ground besides the base${patches.dropped ? `, ${patches.dropped} over the 1000 the cars can feel` : " (the cars feel up to 1000)"}`
}

// -- keys --------------------------------------------------------------------------------------

window.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement
  if (target.closest('input, select, textarea, dialog[open]')) return
  const key = event.key.toLowerCase()
  if ((event.ctrlKey || event.metaKey) && key === 's') {
    event.preventDefault()
    save()
    return
  }
  if ((event.ctrlKey || event.metaKey) && key === 'z') {
    event.preventDefault()
    if (event.shiftKey) redo()
    else undo()
    return
  }
  if ((event.ctrlKey || event.metaKey) && key === 'y') {
    event.preventDefault()
    redo()
    return
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (event.code === 'Space') {
    spaceHeld = true
    board.classList.add('can-pan')
    event.preventDefault()
    return
  }
  const picked = TOOLS.find((t) => t.key === key)
  if (picked) return chooseTool(picked.id)
  if (key === '[') return chooseSize(size - 1)
  if (key === ']') return chooseSize(size + 1)
  if (key === '0') return fit()
  if (key === 'v') return setLook(!lookOn)
  const w = stage.clientWidth / 2
  const h = stage.clientHeight / 2
  if (key === '+' || key === '=') return zoomAt(1.25, w, h)
  if (key === '-') return zoomAt(1 / 1.25, w, h)
})
window.addEventListener('keyup', (event) => {
  if (event.code === 'Space') {
    spaceHeld = false
    board.classList.remove('can-pan')
  }
})

// -- toast -----------------------------------------------------------------------------------

let toastTimer = 0
function toast(text: string, ms = 3000, action?: { label: string; run: () => void }): void {
  const box = $('toast')
  box.replaceChildren(text)
  if (action) {
    const b = button(action.label, () => {
      action.run()
      box.hidden = true
    })
    box.append(' ', b)
  }
  box.hidden = false
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (box.hidden = true), ms)
}

// -- start ---------------------------------------------------------------------------------------

const releaseGuard = session.guardUnload(window)

async function start(): Promise<void> {
  chooseTool('brush')
  chooseGround(groundIndex('#'))
  chooseSize(3)
  await arenaLibrary.ready

  // A share link wins; then a return from a test drive; then the crash draft.
  const shared = arenaFormat.readShareFromLocation()
  if (shared.document) {
    session.openDocument(shared.document, { force: true })
    adopt(session.state.doc, true)
    toast(`Opened “${shared.document.name}” from a link. Save keeps it here.`, 5000)
    return
  }
  if (shared.error) toast(`That link did not hold an arena: ${shared.error}`, 5000)

  let back: { id: string | null; doc: ArenaFile; dirty: boolean } | null = null
  try {
    back = JSON.parse(sessionStorage.getItem(RETURN_KEY) ?? 'null')
    sessionStorage.removeItem(RETURN_KEY)
  } catch {
    back = null
  }
  if (back) {
    if (back.id && session.open(back.id, { force: true })) {
      if (back.dirty) session.update(fileOf(back.doc))
    } else {
      session.openDocument(fileOf(back.doc), { force: true })
    }
    adopt(session.state.doc, true)
    return
  }

  if (session.hasDraft()) {
    session.restoreDraft()
    adopt(session.state.doc, true)
    toast('Brought back the arena you had not saved', 4000)
    return
  }
  adopt(session.state.doc, true)
}

void start()
