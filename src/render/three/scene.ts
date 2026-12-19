// THE 3D VIEW: the same match, seen from a car.
//
// This draws exactly what the top-down renderer draws, from the same state,
// with three.js: the arena stood up into rock and concrete (ground.ts), the
// seven cars as models (cars.ts), and a camera riding behind or inside each
// view's car (rig.ts). Like the canvas renderer it reads the simulation and
// writes nothing back, so a player can change views in the middle of a match,
// and two players online can each be in a different one.
//
// One WebGL canvas sits under the game's own canvas, which stays on top for
// everything flat: the minimap, the arrows, the names. `render` hands back a
// projector per view so those can be put where the 3D picture has things.
//
// Coordinates are the simulation's pixels: its x is x, its y is z, and y is up.

import * as THREE from 'three'
import { burstFrame } from '@ccllc/arcade/burst'
import type { SpriteAsset } from '@ccllc/arcade/sprite'
import { BASE_RADIUS, GROUND, PAD_RADIUS, TILE, TPS, modelOf, teamOf, type ArenaWorld, type Car, type PickupKind, type State } from '../../sim/index.js'
import { LIVERIES, PAINTS, coloursOf, drawBase, drawPad, drawPickup } from '../art.js'
import type { Effects } from '../effects.js'
import type { View } from '../renderer.js'
import { buildCar, setGun, type CarRig } from './cars.js'
import { PIT_DEPTH, PIT_KIND, buildHeights, buildWalls } from './ground.js'
import { CHASE_DISTANCE, chaseShot, cockpitShot, turnToward, type Pose } from './rig.js'

export type View3d = 'chase' | 'cockpit'

export interface Frame3d {
  state: State
  views: readonly View[]
  dt: number
  time: number
  view: View3d
  /** The Display zoom: nearer is bigger. */
  zoom: number
  shadows: boolean
  /** Where a car is drawn this frame, part-way between two ticks. */
  poseAt(seat: number): Pose
  /** How far a bullet is through its tick. */
  alpha: number
  effects: Effects
  pulses: readonly { x: number; y: number; r: number; age: number }[]
  /** A view's own zoom from the keys and the wheel, as a factor. */
  lookOf(seat: number): number
  /** Art the workshop (or the other machine) has for a car, or null for its model. */
  spriteFor(car: Car): SpriteAsset | null
  pickupArt(kind: PickupKind): SpriteAsset | undefined
}

/** A view's camera, for putting flat things over the 3D picture. */
export interface Projector {
  view: View
  /** Where a point `h` above the ground at (x, y) lands in the view, and whether it is in front of the camera. */
  toScreen(x: number, y: number, h: number): { x: number; y: number; ahead: boolean }
  /** Where the camera is on the ground, and which way it faces. */
  x: number
  y: number
  yaw: number
}

export interface Scene3d {
  resize(width: number, height: number, dpr: number): void
  /** A new match: every camera starts again on its car. */
  reset(): void
  render(frame: Frame3d): Projector[]
  kick(seat: number, amount: number): void
  /** A blast lights what is round it for a moment. */
  flash(x: number, y: number, power: number): void
  panView(seat: number, dx: number, dy: number): void
  holdView(seat: number, holding: boolean): void
  resetView(seat: number): void
  /** The workshop's art has changed: draw the cars and pickups again. */
  refreshArt(): void
  dispose(): void
}

// -- small things ---------------------------------------------------------------------

const rgbCache = new Map<string, [number, number, number]>()
/** '#rrggbb' as three numbers 0..1, as written (not linear): for the shaders here that put colours straight out. */
function rgbOf(text: string): [number, number, number] {
  let found = rgbCache.get(text)
  if (!found) {
    const n = parseInt(text.length === 4 ? text.slice(1).replace(/./g, '$&$&') : text.slice(1, 7), 16)
    found = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
    if (rgbCache.size > 500) rgbCache.clear()
    rgbCache.set(text, found)
  }
  return found
}

const side = (state: State, seat: number): string => LIVERIES[teamOf(state, seat) % LIVERIES.length]!

/** Things that come and go by the frame: as many as are asked for are shown, the rest hidden. */
class Pool<T extends THREE.Object3D> {
  private readonly items: T[] = []
  private used = 0
  constructor(private readonly parent: THREE.Object3D, private readonly make: () => T) {}
  begin(): void {
    this.used = 0
  }
  next(): T {
    let item = this.items[this.used]
    if (!item) {
      item = this.make()
      this.items.push(item)
      this.parent.add(item)
    }
    item.visible = true
    this.used += 1
    return item
  }
  end(): void {
    for (let i = this.used; i < this.items.length; i += 1) this.items[i]!.visible = false
  }
}

// -- the ground -----------------------------------------------------------------------

const DETAIL = 512
/** World pixels one copy of a ground texture covers: eight tiles. */
const DETAIL_SPAN = 320

const LOOKS: Record<string, [string, string, string]> = {
  d: ['#80603d', '#6b4f31', '#9a7a52'],
  g: ['#4b7a35', '#3c652a', '#65953f'],
  t: ['#46494f', '#3a3d42', '#55585f'],
  s: ['#cdb17a', '#b89a62', '#e0c793'],
  i: ['#bfe3f0', '#9fcde0', '#e8f8ff'],
  w: ['#55432d', '#433422', '#6d5a40'],
  o: ['#16151a', '#0c0b0f', '#2a2833'],
  p: ['#060607', '#000000', '#141416'],
  '#': ['#80603d', '#6b4f31', '#9a7a52'],
  c: ['#80603d', '#6b4f31', '#9a7a52'],
}

/** A stream of repeatable 0..1 numbers from a seed: the ground looks the same on every visit. Presentation only. */
function stream(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** One kind of ground as a picture that repeats: the same specks the map from above has, without a seam. */
function paintDetail(char: string, index: number): Uint8ClampedArray {
  const canvas = document.createElement('canvas')
  canvas.width = DETAIL
  canvas.height = DETAIL
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const [base, dark, light] = LOOKS[char] ?? LOOKS.d!
  ctx.fillStyle = base
  ctx.fillRect(0, 0, DETAIL, DETAIL)
  const k = DETAIL / DETAIL_SPAN
  // A mark, drawn again across the edge it falls off, so the picture tiles.
  const mark = (x: number, y: number, w: number, h: number): void => {
    for (const ox of x + w > DETAIL_SPAN ? [0, -DETAIL_SPAN] : [0]) {
      for (const oy of y + h > DETAIL_SPAN ? [0, -DETAIL_SPAN] : [0]) ctx.fillRect((x + ox) * k, (y + oy) * k, w * k, h * k)
    }
  }
  const next = stream(977 + index * 7919)
  // Broad, faint patches first, so a big stretch of one ground is not one flat colour.
  for (let n = 0; n < 46; n += 1) {
    ctx.globalAlpha = 0.09
    ctx.fillStyle = next() < 0.5 ? dark : light
    const size = 26 + next() * 60
    ctx.beginPath()
    const x = next() * DETAIL_SPAN
    const y = next() * DETAIL_SPAN
    for (const ox of [0, -DETAIL_SPAN, DETAIL_SPAN]) for (const oy of [0, -DETAIL_SPAN, DETAIL_SPAN]) ctx.ellipse((x + ox) * k, (y + oy) * k, size * k, size * k * (0.5 + next() * 0.5), 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  const count = char === 't' ? 1700 : char === 'i' ? 380 : 1150
  for (let n = 0; n < count; n += 1) {
    const x = next() * DETAIL_SPAN
    const y = next() * DETAIL_SPAN
    const pick = next()
    ctx.fillStyle = pick < 0.5 ? dark : light
    if (char === 'g') mark(x, y, 1.5, 4 + pick * 3)
    else if (char === 's') mark(x, y, 5 + pick * 6, 1)
    else if (char === 'i') {
      ctx.globalAlpha = 0.6
      mark(x, y, 10 + pick * 14, 1.5)
      ctx.globalAlpha = 1
    } else {
      const r = char === 't' ? 1 : 1 + pick * 2
      mark(x, y, r, r)
    }
  }
  if (char === 'd') {
    ctx.fillStyle = '#5e4a35'
    for (let n = 0; n < 9; n += 1) mark(next() * (DETAIL_SPAN - 8), next() * (DETAIL_SPAN - 8), 5, 3.5)
  }
  if (char === 'o' || char === 'w') {
    ctx.globalAlpha = char === 'o' ? 0.16 : 0.1
    ctx.fillStyle = char === 'o' ? '#7a5cff' : '#c9d6e0'
    for (let n = 0; n < 26; n += 1) {
      ctx.beginPath()
      ctx.ellipse(next() * DETAIL, next() * DETAIL, 22 * k, 9 * k, next() * 3, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }
  return ctx.getImageData(0, 0, DETAIL, DETAIL).data
}

let detailTexture: THREE.DataArrayTexture | null = null
/** Every kind of ground, one layer each. Made once: every arena uses the same ten. */
function groundDetail(anisotropy: number): THREE.DataArrayTexture {
  if (detailTexture) return detailTexture
  const data = new Uint8Array(DETAIL * DETAIL * 4 * GROUND.length)
  GROUND.forEach((kind, index) => data.set(paintDetail(kind.char, index), index * DETAIL * DETAIL * 4))
  const texture = new THREE.DataArrayTexture(data, DETAIL, DETAIL, GROUND.length)
  texture.format = THREE.RGBAFormat
  texture.type = THREE.UnsignedByteType
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = anisotropy
  texture.needsUpdate = true
  detailTexture = texture
  return texture
}

/**
 * The ground: one flat sheet the size of the arena. Its shader looks up which
 * kind of ground each point is from a one-byte-a-tile map and paints that
 * kind's texture, blending into the neighbouring tile near the join, darkening
 * at the foot of a wall, and leaving a hole where there is a pit.
 */
function groundMaterial(world: ArenaWorld, anisotropy: number): { material: THREE.Material; kinds: THREE.DataTexture } {
  const data = new Uint8Array(world.cols * world.rows * 4)
  for (let i = 0; i < world.cells.length; i += 1) {
    data[i * 4] = world.cells[i]!
    data[i * 4 + 1] = GROUND[world.cells[i]!]!.solid ? 255 : 0
    data[i * 4 + 3] = 255
  }
  const kinds = new THREE.DataTexture(data, world.cols, world.rows, THREE.RGBAFormat, THREE.UnsignedByteType)
  kinds.minFilter = THREE.NearestFilter
  kinds.magFilter = THREE.NearestFilter
  kinds.needsUpdate = true
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uKinds = { value: kinds }
    shader.uniforms.uDetail = { value: groundDetail(anisotropy) }
    shader.uniforms.uGrid = { value: new THREE.Vector2(world.cols, world.rows) }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uKinds;
        uniform highp sampler2DArray uDetail;
        uniform vec2 uGrid;
        varying vec2 vGround;
        // x: which kind of ground a tile is. y: above a half where it is solid.
        vec2 kindAt(ivec2 cell) {
          vec4 t = texelFetch(uKinds, clamp(cell, ivec2(0), ivec2(uGrid) - 1), 0);
          return vec2(floor(t.r * 255.0 + 0.5), t.g);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `{
          vec2 tile = vGround / ${TILE.toFixed(1)};
          ivec2 cell = ivec2(floor(tile));
          vec2 here = kindAt(cell);
          if (here.x == ${PIT_KIND.toFixed(1)}) discard;
          vec2 uv = vGround / ${DETAIL_SPAN.toFixed(1)};
          vec3 col = texture(uDetail, vec3(uv, here.x)).rgb;
          vec2 e = fract(tile) - 0.5;
          vec2 beside = kindAt(cell + ivec2(e.x > 0.0 ? 1 : -1, 0));
          vec2 beyond = kindAt(cell + ivec2(0, e.y > 0.0 ? 1 : -1));
          vec3 colBeside = texture(uDetail, vec3(uv, beside.x)).rgb;
          vec3 colBeyond = texture(uDetail, vec3(uv, beyond.x)).rgb;
          float wx = smoothstep(0.3, 0.5, abs(e.x));
          float wy = smoothstep(0.3, 0.5, abs(e.y));
          float lit = 1.0;
          if (beside.y > 0.5 || beside.x == ${PIT_KIND.toFixed(1)}) lit *= 1.0 - 0.4 * wx; else col = mix(col, colBeside, wx * 0.5);
          if (beyond.y > 0.5 || beyond.x == ${PIT_KIND.toFixed(1)}) lit *= 1.0 - 0.4 * wy; else col = mix(col, colBeyond, wy * 0.5);
          diffuseColor.rgb = col * lit;
        }`,
      )
  }
  return { material, kinds }
}

let gritTexture: THREE.CanvasTexture | null = null
/** A pale, speckled picture that rock and concrete are multiplied by, so a wall is not one flat colour. */
function grit(): THREE.CanvasTexture {
  if (gritTexture) return gritTexture
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#e6e6e6'
  ctx.fillRect(0, 0, 256, 256)
  const next = stream(4241)
  for (let n = 0; n < 2600; n += 1) {
    const v = next()
    ctx.fillStyle = v < 0.5 ? `rgba(0,0,0,${0.05 + v * 0.3})` : `rgba(255,255,255,${(v - 0.5) * 0.5})`
    const size = 1 + next() * 5
    ctx.fillRect(next() * 256, next() * 256, size, size * (0.4 + next()))
  }
  // Cracks: a few long dark strokes.
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'
  ctx.lineWidth = 1.2
  for (let n = 0; n < 14; n += 1) {
    let x = next() * 256
    let y = next() * 256
    ctx.beginPath()
    ctx.moveTo(x, y)
    for (let step = 0; step < 6; step += 1) {
      x += (next() - 0.5) * 50
      y += (next() - 0.3) * 40
      ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  gritTexture = texture
  return texture
}

/** The sky and the light for an arena, from the ground it is mostly made of. */
function weather(world: ArenaWorld): { zenith: string; horizon: string; sun: string; sunPower: number; skyPower: number } {
  switch (world.doc.base) {
    case 'i': return { zenith: '#5f8fc0', horizon: '#dcebf2', sun: '#fff8ee', sunPower: 2.5, skyPower: 1.7 }
    case 's': return { zenith: '#3f8fd6', horizon: '#f2d9a8', sun: '#fff1d0', sunPower: 3, skyPower: 1.4 }
    case 't': return { zenith: '#51667c', horizon: '#b9c2c8', sun: '#fff4e2', sunPower: 2.4, skyPower: 1.5 }
    case 'g': return { zenith: '#3d86cf', horizon: '#cfe6ee', sun: '#fff6e0', sunPower: 2.8, skyPower: 1.5 }
    default: return { zenith: '#4a82b8', horizon: '#e6cfa6', sun: '#ffeccc', sunPower: 2.8, skyPower: 1.4 }
  }
}

// -- particles: every puff, spark and blast as a square that faces the camera -----------------

const MAX_BILLBOARDS = 5000

class Billboards {
  readonly mesh: THREE.Mesh
  private readonly centre = new Float32Array(MAX_BILLBOARDS * 3)
  private readonly shape = new Float32Array(MAX_BILLBOARDS * 4)
  private readonly colour = new Float32Array(MAX_BILLBOARDS * 4)
  private readonly geometry = new THREE.InstancedBufferGeometry()
  private count = 0

  constructor() {
    const g = this.geometry
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    for (const [name, array, size] of [['aCentre', this.centre, 3], ['aShape', this.shape, 4], ['aColour', this.colour, 4]] as const) {
      const attribute = new THREE.InstancedBufferAttribute(array, size)
      attribute.setUsage(THREE.DynamicDrawUsage)
      g.setAttribute(name, attribute)
    }
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      // One batch for smoke and for fire: colours go out multiplied by their alpha, and a glow keeps what is behind it.
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `
        attribute vec3 aCentre;
        attribute vec4 aShape;
        attribute vec4 aColour;
        varying vec2 vCorner;
        varying vec4 vColour;
        varying float vStyle;
        void main() {
          vec4 at = modelViewMatrix * vec4(aCentre, 1.0);
          at.xy += aShape.xy + position.xy * aShape.z;
          vCorner = position.xy;
          vColour = aColour;
          vStyle = aShape.w;
          gl_Position = projectionMatrix * at;
        }`,
      fragmentShader: `
        varying vec2 vCorner;
        varying vec4 vColour;
        varying float vStyle;
        void main() {
          float d = length(vCorner);
          float a;
          float glow = 0.0;
          if (vStyle < 0.5) a = smoothstep(1.0, 0.3, d);
          else if (vStyle < 1.5) { a = smoothstep(1.0, 0.15, d); glow = 1.0; }
          else if (vStyle < 2.5) { a = smoothstep(0.12, 0.0, abs(d - 0.86)); glow = 1.0; }
          else a = step(max(abs(vCorner.x), abs(vCorner.y)), 0.7);
          a *= vColour.a;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vColour.rgb * a, a * (1.0 - glow));
        }`,
    })
    this.mesh = new THREE.Mesh(g, material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 10
  }

  begin(): void {
    this.count = 0
  }

  /**
   * One square at (x, h, z), `size` from its middle to its edge, moved (lx, ly)
   * across and up the screen. Style 0 is soft smoke, 1 a glow, 2 a ring, 3 a shard.
   */
  add(x: number, h: number, z: number, size: number, style: number, colour: string, alpha: number, lx = 0, ly = 0): void {
    if (this.count >= MAX_BILLBOARDS || alpha <= 0.01 || size <= 0) return
    const i = this.count
    this.centre[i * 3] = x
    this.centre[i * 3 + 1] = h
    this.centre[i * 3 + 2] = z
    this.shape[i * 4] = lx
    this.shape[i * 4 + 1] = ly
    this.shape[i * 4 + 2] = size
    this.shape[i * 4 + 3] = style
    const [r, g, b] = rgbOf(colour)
    this.colour[i * 4] = r
    this.colour[i * 4 + 1] = g
    this.colour[i * 4 + 2] = b
    this.colour[i * 4 + 3] = Math.min(1, alpha)
    this.count += 1
  }

  end(): void {
    this.geometry.instanceCount = this.count
    for (const name of ['aCentre', 'aShape', 'aColour']) (this.geometry.getAttribute(name) as THREE.InstancedBufferAttribute).needsUpdate = true
  }
}

// -- decals: flat marks on the ground (skids, scorches, slicks, shadows) ---------------------

const MAX_DECALS = 3200

class Decals {
  readonly mesh: THREE.Mesh
  private readonly positions = new Float32Array(MAX_DECALS * 12)
  private readonly uvs = new Float32Array(MAX_DECALS * 8)
  private readonly colours = new Float32Array(MAX_DECALS * 16)
  private readonly geometry = new THREE.BufferGeometry()
  private count = 0

  constructor() {
    // Two pictures side by side: a disc with a soft rim, and a glow that fades from its middle.
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 64
    const ctx = canvas.getContext('2d')!
    const disc = ctx.createRadialGradient(32, 32, 0, 32, 32, 31)
    disc.addColorStop(0, 'rgba(255,255,255,1)')
    disc.addColorStop(0.72, 'rgba(255,255,255,1)')
    disc.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = disc
    ctx.fillRect(0, 0, 64, 64)
    const fade = ctx.createRadialGradient(96, 32, 0, 96, 32, 31)
    fade.addColorStop(0, 'rgba(255,255,255,1)')
    fade.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = fade
    ctx.fillRect(64, 0, 64, 64)
    const texture = new THREE.CanvasTexture(canvas)
    const index: number[] = []
    for (let i = 0; i < MAX_DECALS; i += 1) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
    this.geometry.setIndex(index)
    for (const [name, array, size] of [['position', this.positions, 3], ['uv', this.uvs, 2], ['color', this.colours, 4]] as const) {
      const attribute = new THREE.BufferAttribute(array, size)
      attribute.setUsage(THREE.DynamicDrawUsage)
      this.geometry.setAttribute(name, attribute)
    }
    const material = new THREE.MeshBasicMaterial({ map: texture, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })
    this.mesh = new THREE.Mesh(this.geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2
  }

  begin(): void {
    this.count = 0
  }

  private put(corners: readonly number[], u0: number, u1: number, colour: string, alpha: number): void {
    if (this.count >= MAX_DECALS || alpha <= 0.004) return
    const i = this.count
    for (let c = 0; c < 4; c += 1) {
      this.positions[i * 12 + c * 3] = corners[c * 2]!
      this.positions[i * 12 + c * 3 + 1] = 0.35
      this.positions[i * 12 + c * 3 + 2] = corners[c * 2 + 1]!
    }
    this.uvs.set([u0, 0, u1, 0, u1, 1, u0, 1], i * 8)
    const [r, g, b] = rgbOf(colour)
    for (let c = 0; c < 4; c += 1) this.colours.set([r, g, b, alpha], i * 16 + c * 4)
    this.count += 1
  }

  /** An ellipse on the ground: a soft-rimmed disc, or (`fade`) a glow thinning from the middle. */
  blob(x: number, z: number, rx: number, rz: number, turn: number, colour: string, alpha: number, fade = false): void {
    const c = Math.cos(turn)
    const s = Math.sin(turn)
    const at = (px: number, pz: number): [number, number] => [x + px * c - pz * s, z + px * s + pz * c]
    const corners = [...at(-rx, rz), ...at(rx, rz), ...at(rx, -rz), ...at(-rx, -rz)]
    this.put(corners, fade ? 0.5 : 0, fade ? 1 : 0.5, colour, alpha)
  }

  /** A stripe from one point to another, `wide` across: a skid mark. */
  stripe(x0: number, z0: number, x1: number, z1: number, wide: number, colour: string, alpha: number): void {
    const dx = x1 - x0
    const dz = z1 - z0
    const length = Math.hypot(dx, dz) || 1
    const nx = (-dz / length) * wide * 0.5
    const nz = (dx / length) * wide * 0.5
    // The middle of the disc is solid all the way across.
    this.put([x0 + nx, z0 + nz, x1 + nx, z1 + nz, x1 - nx, z1 - nz, x0 - nx, z0 - nz], 0.25, 0.25, colour, alpha)
  }

  end(): void {
    this.geometry.setDrawRange(0, this.count * 6)
    for (const name of ['position', 'uv', 'color']) (this.geometry.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true
  }
}

/** A picture laid flat on the ground and redrawn as it changes: a base, a pad. */
class GroundPicture {
  readonly mesh: THREE.Mesh
  readonly canvas = document.createElement('canvas')
  readonly ctx: CanvasRenderingContext2D
  private readonly texture: THREE.CanvasTexture

  constructor(readonly span: number) {
    this.canvas.width = 256
    this.canvas.height = 256
    this.ctx = this.canvas.getContext('2d')!
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.colorSpace = THREE.SRGBColorSpace
    const geometry = new THREE.PlaneGeometry(span, span).rotateX(-Math.PI / 2)
    const material = new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })
    this.mesh = new THREE.Mesh(geometry, material)
    this.mesh.renderOrder = 1
  }

  /** Draw with the origin at the middle, in world pixels. */
  paint(draw: (ctx: CanvasRenderingContext2D) => void): void {
    const ctx = this.ctx
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, 256, 256)
    ctx.setTransform(256 / this.span, 0, 0, 256 / this.span, 128, 128)
    draw(ctx)
    this.texture.needsUpdate = true
  }

  dispose(): void {
    this.texture.dispose()
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
  }
}

// -- the scene -------------------------------------------------------------------------

interface CameraState {
  camera: THREE.PerspectiveCamera
  /** The chase camera's own heading, trailing the car's. */
  yaw: number
  placed: boolean
  /** Looking round by dragging: a turn and a tilt, held, then let go of. */
  turn: number
  tilt: number
  holding: boolean
  sinceHeld: number
  shake: number
  last: Pose
  matrix: THREE.Matrix4
}

interface CarEntry {
  rig: CarRig
  key: string
}

const SUN = new THREE.Vector3(-0.5, 0.82, -0.42).normalize()

export function createScene3d(canvas: HTMLCanvasElement): Scene3d {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())

  const scene = new THREE.Scene()
  const hemi = new THREE.HemisphereLight(0xffffff, 0x6b5a48, 1.4)
  const sun = new THREE.DirectionalLight(0xffffff, 2.8)
  sun.castShadow = true
  sun.shadow.mapSize.set(4096, 4096)
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 1.5
  scene.add(hemi, sun, sun.target)
  // A few lamps kept ready for blasts: adding a light mid-match would recompile every shader.
  const flashes: { light: THREE.PointLight; power: number }[] = []
  for (let i = 0; i < 3; i += 1) {
    const light = new THREE.PointLight(0xffb060, 0, 620, 0)
    scene.add(light)
    flashes.push({ light, power: 0 })
  }

  const skyMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: { zenith: { value: new THREE.Vector3() }, horizon: { value: new THREE.Vector3() }, sun: { value: SUN } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 zenith; uniform vec3 horizon; uniform vec3 sun; varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        vec3 col = mix(horizon, zenith, pow(clamp(dir.y, 0.0, 1.0), 0.55));
        float glare = max(0.0, dot(dir, sun));
        col += vec3(1.0, 0.9, 0.7) * (pow(glare, 400.0) * 1.2 + pow(glare, 12.0) * 0.18);
        gl_FragColor = vec4(col, 1.0);
      }`,
  })
  const sky = new THREE.Mesh(new THREE.SphereGeometry(8000, 24, 12), skyMaterial)
  sky.frustumCulled = false
  sky.renderOrder = -10
  scene.add(sky)

  // What an arena is built of, rebuilt when the arena changes.
  const arena = new THREE.Group()
  scene.add(arena)
  let builtFor: ArenaWorld | null = null
  let heights: Float32Array = new Float32Array(0)
  const arenaOwned: { dispose(): void }[] = []

  // What moves.
  const things = new THREE.Group()
  scene.add(things)
  const billboards = new Billboards()
  const decals = new Decals()
  scene.add(billboards.mesh, decals.mesh)

  const cars = new Map<number, CarEntry>()
  const cameras = new Map<number, CameraState>()
  let artVersion = 0

  // Shared shapes and paints for the small things.
  const unit = {
    box: new THREE.BoxGeometry(1, 1, 1),
    ball: new THREE.SphereGeometry(1, 14, 10),
    drum: new THREE.CylinderGeometry(1, 1, 1, 16),
    cone: new THREE.ConeGeometry(1, 1, 12).rotateZ(-Math.PI / 2),
    ring: new THREE.RingGeometry(0.93, 1, 56).rotateX(-Math.PI / 2),
    beam: new THREE.CylinderGeometry(1, 1, 1, 14, 1, true),
    cloth: new THREE.PlaneGeometry(36, 24, 6, 1).translate(18, 0, 0),
  }
  const basic = (colour: THREE.ColorRepresentation, extra: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color: colour, ...extra })
  const solid = (colour: THREE.ColorRepresentation, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: colour, roughness: 0.6, metalness: 0.1, ...extra })
  const paints = {
    tracerRed: basic(0xffd2a0),
    tracerBlue: basic(0xbfe4ff),
    shell: basic(0xffcf7a),
    missile: solid(0xe8ecef),
    flame: basic(0xffb53c, { transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    dark: solid(0x1b1b1b, { roughness: 0.4, metalness: 0.5 }),
    mine: solid(0x2a2a2a, { metalness: 0.5 }),
    lampOn: basic(0xff3a2a),
    lampOff: basic(0x3a1512),
    crate: solid(0xa5743f, { roughness: 0.85 }),
    crateEdge: solid(0x5e3c17, { roughness: 0.85 }),
    pole: solid(0xe8e2d6),
    barrelRib: solid(0x7a1c12, { roughness: 0.5, metalness: 0.4 }),
    barrelBand: solid(0xf2c230, { roughness: 0.6 }),
    pulse: basic(0x7ad8ff, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    rope: new THREE.LineBasicMaterial({ color: 0x2a1d10 }),
  }
  const sideCache = new Map<string, THREE.MeshBasicMaterial>()
  const sidePaint = (colour: string): THREE.MeshBasicMaterial => {
    let found = sideCache.get(colour)
    if (!found) {
      found = basic(colour)
      sideCache.set(colour, found)
    }
    return found
  }
  const beamCache = new Map<string, THREE.MeshBasicMaterial>()
  const beamPaint = (colour: string): THREE.MeshBasicMaterial => {
    let found = beamCache.get(colour)
    if (!found) {
      found = basic(colour, { transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
      beamCache.set(colour, found)
    }
    return found
  }
  const clothCache = new Map<string, THREE.MeshStandardMaterial>()
  const clothPaint = (colour: string): THREE.MeshStandardMaterial => {
    let found = clothCache.get(colour)
    if (!found) {
      found = solid(colour, { side: THREE.DoubleSide, roughness: 0.8 })
      clothCache.set(colour, found)
    }
    return found
  }

  const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material, shadow = false): THREE.Mesh => {
    const made = new THREE.Mesh(geometry, material)
    made.castShadow = shadow
    return made
  }

  const bullets = new Pool(things, () => mesh(unit.box, paints.tracerRed))
  const shells = new Pool(things, () => mesh(unit.ball, paints.shell))
  const missiles = new Pool(things, () => {
    const group = new THREE.Group()
    const body = mesh(unit.drum, paints.missile, true)
    body.rotation.z = Math.PI / 2
    body.scale.set(4, 22, 4)
    const nose = mesh(unit.cone, paints.tracerRed)
    nose.name = 'nose'
    nose.position.x = 15
    nose.scale.set(8, 4, 4)
    const flame = mesh(unit.cone, paints.flame)
    flame.name = 'flame'
    flame.rotation.y = Math.PI
    flame.position.x = -18
    flame.scale.set(14, 3.5, 3.5)
    group.add(body, nose, flame)
    return group
  })
  const mines = new Pool(things, () => {
    const group = new THREE.Group()
    const plate = mesh(unit.drum, paints.mine, true)
    plate.scale.set(10, 5, 10)
    plate.position.y = 2.5
    const lamp = mesh(unit.ball, paints.lampOff)
    lamp.name = 'lamp'
    lamp.scale.setScalar(2.6)
    lamp.position.y = 6
    group.add(plate, lamp)
    return group
  })
  const bombs = new Pool(things, () => {
    const group = new THREE.Group()
    const ball = mesh(unit.ball, paints.dark, true)
    ball.scale.setScalar(13)
    ball.position.y = 13
    const band = mesh(unit.ring, paints.lampOff)
    band.name = 'band'
    band.scale.setScalar(17)
    band.position.y = 0.6
    const lamp = mesh(unit.ball, paints.lampOn)
    lamp.name = 'lamp'
    lamp.scale.setScalar(3.5)
    lamp.position.y = 26
    group.add(ball, band, lamp)
    return group
  })
  const crates = new Pool(things, () => {
    const group = new THREE.Group()
    const box = mesh(unit.box, paints.crate, true)
    box.scale.set(38, 30, 38)
    box.position.y = 15
    const lid = mesh(unit.box, paints.crateEdge, true)
    lid.scale.set(40, 3, 40)
    lid.position.y = 30
    const skirt = mesh(unit.box, paints.crateEdge)
    skirt.name = 'skirt'
    skirt.scale.set(44, 4, 44)
    skirt.position.y = 2
    group.add(box, lid, skirt)
    return group
  })
  const flags = new Pool(things, () => {
    const group = new THREE.Group()
    const pole = mesh(unit.drum, paints.pole, true)
    pole.scale.set(1.5, 58, 1.5)
    pole.position.y = 29
    const cloth = mesh(unit.cloth, clothPaint('#ffffff'), true)
    cloth.name = 'cloth'
    cloth.position.y = 46
    const beam = mesh(unit.beam, beamPaint('#ffffff'))
    beam.name = 'beam'
    beam.scale.set(7, 320, 7)
    beam.position.y = 160
    group.add(pole, cloth, beam)
    return group
  })
  const pulses = new Pool(things, () => mesh(unit.ring, paints.pulse.clone()))
  const beams = new Pool(things, () => mesh(unit.beam, beamPaint('#ffffff')))
  const pickups = new Pool(things, () => new THREE.Sprite())
  const pictures: GroundPicture[] = []
  let pictureUse = 0
  const pictureFor = (span: number): GroundPicture => {
    let found = pictures[pictureUse]
    if (!found || found.span !== span) {
      found = new GroundPicture(span)
      pictures.splice(pictureUse, 0, found)
      things.add(found.mesh)
    }
    found.mesh.visible = true
    pictureUse += 1
    return found
  }
  const barrels: { group: THREE.Group; body: THREE.MeshStandardMaterial }[] = []
  const ropeGeometry = new THREE.BufferGeometry()
  const ropePoints = new Float32Array(64 * 6)
  ropeGeometry.setAttribute('position', new THREE.BufferAttribute(ropePoints, 3).setUsage(THREE.DynamicDrawUsage))
  const ropes = new THREE.LineSegments(ropeGeometry, paints.rope)
  ropes.frustumCulled = false
  things.add(ropes)

  // Pickup icons: the same drawing the top-down view uses, on a card that faces the camera.
  const iconCache = new Map<string, THREE.SpriteMaterial>()
  function iconFor(kind: PickupKind, shrine: boolean, art: SpriteAsset | undefined): THREE.SpriteMaterial {
    const key = `${kind}|${shrine}|${artVersion}`
    let found = iconCache.get(key)
    if (!found) {
      const icon = document.createElement('canvas')
      icon.width = 128
      icon.height = 128
      const ctx = icon.getContext('2d')!
      ctx.translate(64, 64)
      ctx.scale(1.75, 1.75)
      drawPickup(ctx, kind, 0.3, shrine, art)
      const texture = new THREE.CanvasTexture(icon)
      texture.colorSpace = THREE.SRGBColorSpace
      found = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false })
      iconCache.set(key, found)
    }
    return found
  }

  function buildArena(world: ArenaWorld): void {
    for (const thing of arenaOwned.splice(0)) thing.dispose()
    arena.clear()
    builtFor = world
    heights = buildHeights(world)

    const { material, kinds } = groundMaterial(world, anisotropy)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(world.width, world.height).rotateX(-Math.PI / 2), material)
    floor.position.set(world.width / 2, 0, world.height / 2)
    floor.receiveShadow = true
    arena.add(floor)
    arenaOwned.push(material, kinds, floor.geometry)

    const data = buildWalls(world)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(data.colors, 3))
    geometry.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2))
    geometry.computeBoundingSphere()
    const wallMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, map: grit() })
    const walls = new THREE.Mesh(geometry, wallMaterial)
    walls.castShadow = true
    walls.receiveShadow = true
    arena.add(walls)
    arenaOwned.push(geometry, wallMaterial)

    const air = weather(world)
    const fogColour = new THREE.Color(air.horizon)
    scene.fog = new THREE.Fog(fogColour, 1400, 6200)
    skyMaterial.uniforms.zenith!.value.set(...rgbOf(air.zenith))
    skyMaterial.uniforms.horizon!.value.set(...rgbOf(air.horizon))
    hemi.color.set(air.zenith).lerp(new THREE.Color(0xffffff), 0.6)
    hemi.intensity = air.skyPower
    sun.color.set(air.sun)
    sun.intensity = air.sunPower

    // One shadow map over the whole arena.
    const reach = Math.hypot(world.width, world.height) / 2 + 300
    sun.target.position.set(world.width / 2, 0, world.height / 2)
    sun.position.copy(sun.target.position).addScaledVector(SUN, reach + 600)
    const lens = sun.shadow.camera
    lens.left = -reach
    lens.right = reach
    lens.top = reach
    lens.bottom = -reach
    lens.near = 100
    lens.far = reach * 2 + 1400
    lens.updateProjectionMatrix()
    sun.shadow.needsUpdate = true
  }

  function barrelAt(index: number): { group: THREE.Group; body: THREE.MeshStandardMaterial } {
    let found = barrels[index]
    if (!found) {
      const group = new THREE.Group()
      const body = solid(0xc8321f, { roughness: 0.45, metalness: 0.35 })
      const drum = mesh(unit.drum, body, true)
      drum.scale.set(15, 34, 15)
      drum.position.y = 17
      group.add(drum)
      for (const y of [9, 25]) {
        const rib = mesh(unit.drum, paints.barrelRib)
        rib.scale.set(16, 2.5, 16)
        rib.position.y = y
        group.add(rib)
      }
      const band = mesh(unit.drum, paints.barrelBand)
      band.scale.set(15.4, 6, 15.4)
      band.position.y = 17
      group.add(band)
      found = { group, body }
      barrels[index] = found
      things.add(group)
    }
    return found
  }

  function cameraFor(seat: number): CameraState {
    let found = cameras.get(seat)
    if (!found) {
      found = { camera: new THREE.PerspectiveCamera(62, 1, 2, 9000), yaw: 0, placed: false, turn: 0, tilt: 0, holding: false, sinceHeld: 9, shake: 0, last: { x: 0, y: 0, heading: 0 }, matrix: new THREE.Matrix4() }
      cameras.set(seat, found)
    }
    return found
  }

  function syncCars(frame: Frame3d): void {
    const { state, dt } = frame
    for (const car of state.cars) {
      const team = teamOf(state, car.seat)
      const sprite = frame.spriteFor(car)
      const key = `${car.model}|${car.paint}|${team}|${sprite ? 'art' : ''}|${artVersion}`
      let entry = cars.get(car.seat)
      if (!entry || entry.key !== key) {
        if (entry) {
          things.remove(entry.rig.group)
          entry.rig.dispose()
        }
        const painted = Boolean(car.paint && PAINTS[car.paint]?.colours)
        const rig = buildCar(car.model, coloursOf(team, car.paint), LIVERIES[team % LIVERIES.length]!, painted, sprite)
        rig.group.rotation.order = 'YXZ'
        things.add(rig.group)
        entry = { rig, key }
        cars.set(car.seat, entry)
      }
      const rig = entry.rig
      rig.group.visible = car.alive
      if (!car.alive) continue
      const pose = frame.poseAt(car.seat)
      const c = Math.cos(pose.heading)
      const s = Math.sin(pose.heading)
      const forward = car.rig.vx * c + car.rig.vy * s
      const speed = Math.hypot(car.rig.vx, car.rig.vy)
      rig.group.position.set(pose.x, 0, pose.y)
      // The body leans out of a corner, a little.
      const lean = Math.max(-1, Math.min(1, (car.rig.steer * forward) / 500)) * 0.07
      rig.group.rotation.set(-lean, -pose.heading, 0)
      for (const pivot of rig.steered) pivot.rotation.y = -car.rig.steer
      for (const wheel of rig.wheels) wheel.mesh.rotation.z -= (forward * dt) / wheel.radius
      rig.brake.emissiveIntensity = car.throttle === 0 && speed > 40 ? 3 : 0.25
      setGun(rig, modelOf(car.model).gun, car.mod)
      const rotary = rig.mount.getObjectByName('rotary')
      if (rotary) rotary.rotation.x += dt * 26
      rig.nitro.visible = car.nitroTicks > 0
      if (rig.nitro.visible) rig.nitro.scale.setScalar(0.8 + Math.random() * 0.45)
      rig.shield.visible = car.shield > 0
      if (rig.shield.visible) (rig.shield.material as THREE.MeshBasicMaterial).opacity = 0.2 + 0.1 * Math.sin(frame.time * 18)
    }
    for (const [seat, entry] of cars) {
      if (seat < state.cars.length) continue
      things.remove(entry.rig.group)
      entry.rig.dispose()
      cars.delete(seat)
    }
  }

  function syncThings(frame: Frame3d): void {
    const { state, time } = frame
    const t = time

    // Pickups: a card that bobs, and a pool of its colour on the ground under it.
    pickups.begin()
    for (const pickup of state.pickups) {
      const card = pickups.next()
      card.material = iconFor(pickup.kind, pickup.shrine, frame.pickupArt(pickup.kind))
      card.position.set(pickup.x, 30 + Math.sin(t * 3 + pickup.id) * 4, pickup.y)
      card.scale.setScalar(pickup.shrine ? 78 : 64)
    }
    pickups.end()

    // Barrels stand where the arena put them; a blown one is away for a while.
    state.barrels.forEach((barrel, index) => {
      const made = barrelAt(index)
      made.group.visible = barrel.down === 0
      if (barrel.down > 0) return
      made.group.position.set(barrel.x, 0, barrel.y)
      const wear = 1 - Math.max(0, barrel.hp) / state.rules.barrelHp
      made.body.color.set(0xc8321f).lerp(new THREE.Color(0x5a2018), wear * 0.7)
      const lit = barrel.fuse > 0
      made.body.emissive.set(lit ? 0xff5a10 : 0x000000)
      made.body.emissiveIntensity = lit ? 0.6 + 0.5 * Math.sin(t * 40) : 0
      if (lit && frame.dt > 0 && Math.random() < frame.dt * 40) frame.effects.puff(barrel.x + (Math.random() - 0.5) * 14, barrel.y + (Math.random() - 0.5) * 14, 'fire', 0, 0, 7)
    })
    for (let i = state.barrels.length; i < barrels.length; i += 1) barrels[i]!.group.visible = false

    mines.begin()
    for (const mine of state.mines) {
      const made = mines.next()
      made.position.set(mine.x, 0, mine.y)
      const armed = mine.arm === 0
      const blink = armed && Math.sin(t * 6) > 0
      ;(made.getObjectByName('lamp') as THREE.Mesh).material = blink ? (mine.owner >= 0 ? sidePaint(side(state, mine.owner)) : paints.lampOn) : paints.lampOff
    }
    mines.end()

    bombs.begin()
    for (const bomb of state.bombs) {
      const made = bombs.next()
      made.position.set(bomb.x, 0, bomb.y)
      ;(made.getObjectByName('band') as THREE.Mesh).material = sidePaint(side(state, bomb.owner))
      made.getObjectByName('lamp')!.visible = Math.sin(t * (bomb.fuse < 60 ? 10 : 3) * Math.PI) > 0
    }
    bombs.end()

    bullets.begin()
    shells.begin()
    for (const bullet of state.bullets) {
      const x = bullet.x - (bullet.vx * (1 - frame.alpha)) / 60
      const y = bullet.y - (bullet.vy * (1 - frame.alpha)) / 60
      if (bullet.size > 1.5) {
        const made = shells.next()
        made.position.set(x, 15, y)
        made.scale.setScalar(3 * bullet.size)
        continue
      }
      const made = bullets.next()
      made.material = bullet.owner === 0 ? paints.tracerRed : paints.tracerBlue
      made.position.set(x, 14, y)
      made.rotation.y = -Math.atan2(bullet.vy, bullet.vx)
      made.scale.set(22 * bullet.size, 2.6 * bullet.size, 2.6 * bullet.size)
    }
    bullets.end()
    shells.end()

    missiles.begin()
    for (const missile of state.missiles) {
      const made = missiles.next()
      made.position.set(missile.x, 15, missile.y)
      made.rotation.y = -missile.heading
      ;(made.getObjectByName('nose') as THREE.Mesh).material = sidePaint(side(state, missile.owner))
      made.getObjectByName('flame')!.scale.x = 12 + Math.random() * 8
    }
    missiles.end()

    // Crates, and the lines they are towed on.
    crates.begin()
    let rope = 0
    for (const crate of state.crates) {
      const made = crates.next()
      made.position.set(crate.x, 0, crate.y)
      made.rotation.y = -(Math.atan2(crate.vy, crate.vx) * 0.15 + crate.id)
      const skirt = made.getObjectByName('skirt') as THREE.Mesh
      skirt.visible = crate.carrier >= 0
      if (crate.carrier >= 0) skirt.material = sidePaint(side(state, crate.carrier))
      if (crate.carrier < 0 || rope >= 64) continue
      let ax: number
      let ay: number
      if (crate.link === 0) {
        const p = frame.poseAt(crate.carrier)
        ax = p.x - Math.cos(p.heading) * 38
        ay = p.y - Math.sin(p.heading) * 38
      } else {
        const ahead = state.crates.find((other) => other.carrier === crate.carrier && other.link === crate.link - 1)
        if (!ahead) continue
        ax = ahead.x
        ay = ahead.y
      }
      ropePoints.set([ax, 9, ay, crate.x, 12, crate.y], rope * 6)
      rope += 1
    }
    crates.end()
    ropeGeometry.setDrawRange(0, rope * 2)
    ropeGeometry.getAttribute('position').needsUpdate = true

    // Flags: on the ground with a beam over them, or flying from their carrier's roof.
    flags.begin()
    for (const flag of state.flags) {
      const made = flags.next()
      const colour = side(state, flag.seat)
      const cloth = made.getObjectByName('cloth') as THREE.Mesh
      cloth.material = clothPaint(colour)
      cloth.rotation.y = 0.5 + Math.sin(t * 5 + flag.seat) * 0.35
      const beam = made.getObjectByName('beam') as THREE.Mesh
      beam.visible = flag.carrier < 0
      beam.material = beamPaint(colour)
      if (flag.carrier >= 0) {
        const p = frame.poseAt(flag.carrier)
        made.position.set(p.x, (cars.get(flag.carrier)?.rig.roof ?? 22) - 4, p.y)
        made.scale.setScalar(0.8)
      } else {
        made.position.set(flag.x, 0, flag.y)
        made.scale.setScalar(1)
      }
    }
    flags.end()

    // The ground a mode is played on: bases, then pads, each with a beam to find it by.
    for (let i = 0; i < pictureUse; i += 1) pictures[i]!.mesh.visible = false
    pictureUse = 0
    beams.begin()
    if (state.mode === 'haul' || state.mode === 'flag') {
      state.world.bases.forEach((base, seat) => {
        const picture = pictureFor(BASE_RADIUS * 2 + 24)
        picture.mesh.position.set(base.x, 0.3, base.y)
        picture.paint((ctx) => drawBase(ctx, seat, BASE_RADIUS, t, seat === 0 ? 'RED BASE' : 'BLUE BASE'))
        const beam = beams.next()
        beam.material = beamPaint(LIVERIES[seat % LIVERIES.length]!)
        beam.position.set(base.x, 200, base.y)
        beam.scale.set(26, 400, 26)
      })
    }
    const need = Math.max(1, state.rules.captureSeconds * TPS)
    for (const pad of state.pads) {
      const picture = pictureFor(PAD_RADIUS * 2 + 44)
      picture.mesh.position.set(pad.x, 0.3, pad.y)
      picture.paint((ctx) => drawPad(ctx, pad.owner, pad.by, pad.progress / need, PAD_RADIUS, t))
      const beam = beams.next()
      beam.material = beamPaint(pad.owner >= 0 ? LIVERIES[pad.owner % LIVERIES.length]! : '#c9c2b4')
      beam.position.set(pad.x, 180, pad.y)
      beam.scale.set(18, 360, 18)
    }
    beams.end()

    pulses.begin()
    for (const pulse of frame.pulses) {
      const share = pulse.age / 0.6
      const made = pulses.next()
      made.position.set(pulse.x, 6, pulse.y)
      made.scale.setScalar(pulse.r * Math.min(1, share * 1.4))
      ;(made.material as THREE.MeshBasicMaterial).opacity = (1 - share) * 0.9
    }
    pulses.end()
  }

  function syncEffects(frame: Frame3d): void {
    const { state, effects } = frame
    decals.begin()
    for (const scorch of effects.scorches) decals.blob(scorch.x, scorch.y, scorch.r, scorch.r, 0, '#0a0806', 0.6 * Math.max(0, 1 - scorch.age / 40), true)
    for (const skid of effects.skids) decals.stripe(skid.x0, skid.y0, skid.x1, skid.y1, 7, '#14100c', 0.34 * Math.max(0, 1 - skid.age / 25))
    for (const slick of state.slicks) {
      const fade = Math.min(1, slick.life / 60)
      decals.blob(slick.x, slick.y, 56, 44, (slick.x % 7) / 7, '#0d0c12', 0.88 * fade)
      decals.blob(slick.x - 10, slick.y - 8, 24, 10, 0.4, '#8a6cff', 0.25 * fade)
    }
    if (!frame.shadows) {
      // No real shadows: a dark patch under each car and barrel instead.
      for (const car of state.cars) {
        if (!car.alive) continue
        const pose = frame.poseAt(car.seat)
        const model = modelOf(car.model)
        decals.blob(pose.x, pose.y, model.length / 2 + 6, model.width / 2 + 6, pose.heading, '#000000', 0.4)
      }
      for (const barrel of state.barrels) if (barrel.down === 0) decals.blob(barrel.x, barrel.y, 20, 20, 0, '#000000', 0.35)
    }
    decals.end()

    billboards.begin()
    for (const p of effects.particles) {
      const age = p.max - p.life
      const share = p.life / p.max
      if (p.kind === 'smoke') billboards.add(p.x, 12 + age * 46, p.y, p.size * 1.25, 0, p.colour, 0.4 * share)
      else if (p.kind === 'fire') billboards.add(p.x, 13 + age * 34, p.y, p.size * 1.3, 1, p.colour, share)
      else billboards.add(p.x, 10 + age * 150 - age * age * 520, p.y, p.size, 1, p.colour, share)
    }
    // A designed burst is a flat picture: stood up to face the camera, it is a blast seen from the side.
    for (const burst of effects.live) {
      const frameData = burstFrame(burst.runtime)
      const lift = 12 + burst.scale * 7
      for (const shape of frameData.shapes) {
        const style = shape.kind === 'smoke' ? 0 : shape.kind === 'ring' ? 2 : shape.kind === 'shard' ? 3 : 1
        billboards.add(burst.x, lift, burst.y, Math.max(0.5, shape.size) * burst.scale * (style === 3 ? 0.8 : 1), style, shape.color, shape.alpha, shape.x * burst.scale, -shape.y * burst.scale)
      }
    }
    billboards.end()
  }

  function place(frame: Frame3d, view: View): CameraState {
    const { state, dt } = frame
    const cam = cameraFor(view.seat)
    const car = state.cars[view.seat]!
    const entry = cars.get(view.seat)
    let pose = frame.poseAt(view.seat)
    // A wrecked car's view stays on the wreck until it is back.
    if (!car.alive) pose = { ...cam.last, x: pose.x, y: pose.y }
    const jumped = Math.abs(pose.x - cam.last.x) > 200 || Math.abs(pose.y - cam.last.y) > 200
    if (!cam.placed || jumped) {
      cam.yaw = pose.heading
      cam.placed = true
    }
    cam.last = pose
    cam.yaw = turnToward(cam.yaw, pose.heading, 1 - Math.exp(-5.5 * dt))
    // Let go of, a dragged view waits a moment and then swings back.
    if (!cam.holding) {
      cam.sinceHeld += dt
      if (cam.sinceHeld > 1.2) {
        const back = 1 - Math.exp(-4 * dt)
        cam.turn -= cam.turn * back
        cam.tilt -= cam.tilt * back
      }
    }
    cam.shake = Math.max(0, cam.shake - 40 * dt)

    const look = frame.lookOf(view.seat)
    const camera = cam.camera
    camera.aspect = view.w / Math.max(1, view.h)
    // A tall, narrow view (half a split screen) needs a wider lens to see as much to each side.
    const widen = camera.aspect < 1.1 ? 10 : 0
    if (frame.view === 'cockpit') {
      const eye = entry?.rig.eye ?? { x: 0, h: 22 }
      const shot = cockpitShot(pose, eye.x, eye.h, cam.turn, -cam.tilt * 0.6)
      camera.fov = Math.max(48, Math.min(96, (76 + widen) / Math.sqrt(look)))
      camera.position.set(shot.x, shot.h, shot.y)
      camera.up.set(0, 1, 0)
      camera.lookAt(shot.tx, shot.th, shot.ty)
    } else {
      const distance = CHASE_DISTANCE / Math.max(0.3, frame.zoom * look)
      const shot = chaseShot(state.world, heights, pose, cam.yaw + cam.turn, distance, cam.tilt)
      camera.fov = 60 + widen + (car.alive && car.nitroTicks > 0 ? 6 : 0)
      camera.position.set(shot.x, shot.h, shot.y)
      camera.up.set(0, 1, 0)
      camera.lookAt(shot.tx, shot.th, shot.ty)
    }
    if (cam.shake > 0) {
      const amount = cam.shake * (frame.view === 'cockpit' ? 0.12 : 0.3)
      camera.position.x += (Math.random() - 0.5) * amount
      camera.position.y += (Math.random() - 0.5) * amount
      camera.position.z += (Math.random() - 0.5) * amount
    }
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    cam.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    return cam
  }

  const point = new THREE.Vector4()
  const facing = new THREE.Vector3()

  return {
    resize(width, height, dpr) {
      renderer.setPixelRatio(dpr)
      renderer.setSize(Math.max(1, width), Math.max(1, height), false)
    },

    reset() {
      // The arena itself is built by the first frame that draws it: most matches (the ones behind the menu) never are.
      cameras.clear()
      for (const flash of flashes) flash.power = 0
    },

    kick(seat, amount) {
      const cam = cameraFor(seat)
      cam.shake = Math.max(cam.shake, amount)
    },

    flash(x, y, power) {
      // The dimmest lamp is the one to reuse.
      let pick = flashes[0]!
      for (const flash of flashes) if (flash.power < pick.power) pick = flash
      pick.power = power
      pick.light.position.set(x, 60, y)
    },

    panView(seat, dx, dy) {
      const cam = cameraFor(seat)
      cam.turn = Math.max(-Math.PI, Math.min(Math.PI, cam.turn - dx * 0.006))
      cam.tilt = Math.max(-0.25, Math.min(0.6, cam.tilt + dy * 0.003))
    },

    holdView(seat, holding) {
      const cam = cameraFor(seat)
      cam.holding = holding
      if (!holding) cam.sinceHeld = 0
    },

    resetView(seat) {
      const cam = cameraFor(seat)
      cam.turn = 0
      cam.tilt = 0
      cam.placed = false
    },

    refreshArt() {
      artVersion += 1
      for (const material of iconCache.values()) {
        material.map?.dispose()
        material.dispose()
      }
      iconCache.clear()
    },

    render(frame) {
      const { state, views, dt } = frame
      if (builtFor !== state.world) buildArena(state.world)
      syncCars(frame)
      syncThings(frame)
      syncEffects(frame)
      for (const flash of flashes) {
        flash.power = Math.max(0, flash.power - dt * 9)
        flash.light.intensity = flash.power
      }
      sun.castShadow = frame.shadows
      renderer.shadowMap.needsUpdate = frame.shadows

      const size = renderer.getSize(new THREE.Vector2())
      renderer.setScissorTest(false)
      renderer.setClearColor(0x000000, 1)
      renderer.clear()
      renderer.setScissorTest(true)
      const projectors: Projector[] = []
      for (const view of views) {
        const cam = place(frame, view)
        const own = frame.view === 'cockpit' ? cars.get(view.seat) : undefined
        if (own) {
          // From the driver's seat, the glass and the cage round it are not in the way.
          for (const part of own.rig.cabin) part.visible = false
          own.rig.shield.visible = false
          own.rig.ring.visible = false
        }
        sky.position.copy(cam.camera.position)
        const bottom = size.y - view.y - view.h
        renderer.setViewport(view.x, bottom, view.w, view.h)
        renderer.setScissor(view.x, bottom, view.w, view.h)
        renderer.render(scene, cam.camera)
        if (own) {
          for (const part of own.rig.cabin) part.visible = true
          own.rig.shield.visible = (state.cars[view.seat]?.shield ?? 0) > 0
          own.rig.ring.visible = Boolean(state.cars[view.seat]?.paint && PAINTS[state.cars[view.seat]!.paint]?.colours)
        }
        cam.camera.getWorldDirection(facing)
        const matrix = cam.matrix
        projectors.push({
          view,
          x: cam.camera.position.x,
          y: cam.camera.position.z,
          yaw: Math.atan2(facing.z, facing.x),
          toScreen(x, y, h) {
            point.set(x, h, y, 1).applyMatrix4(matrix)
            const w = Math.abs(point.w) < 1e-6 ? 1e-6 : point.w
            return { x: view.x + (point.x / w * 0.5 + 0.5) * view.w, y: view.y + (0.5 - point.y / w * 0.5) * view.h, ahead: point.w > 0 }
          },
        })
      }
      return projectors
    },

    dispose() {
      for (const thing of arenaOwned.splice(0)) thing.dispose()
      for (const entry of cars.values()) entry.rig.dispose()
      for (const picture of pictures) picture.dispose()
      renderer.dispose()
    },
  }
}

/** How deep a pit is drawn, for anything that wants to show a car going down one. */
export const PIT_FLOOR = -PIT_DEPTH
