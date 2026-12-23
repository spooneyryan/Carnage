// Everything that flies about and fades: explosions, smoke, sparks, skid
// marks, scorch marks and the words that float up off a pickup. All of it is
// presentation — it may use the wall clock and `Math.random`, and it may
// differ between the two players' screens — and none of it reaches back into
// the simulation. It is fed from the simulation's settled events and from
// looking at where the cars are.

import {
  advanceBurst,
  burstFrame,
  createBurstPreset,
  createBurstRuntime,
  drawBurst,
  normalizeBurst,
  type BurstDefinition,
  type BurstRuntime,
} from '@ccllc/arcade/burst'
import { BURST_SLOTS, type BurstSlot, type Workshop } from '../store.js'
import { neon } from './skin.js'

/** A top-down explosion: the side-view presets without their gravity. */
function flat(name: string, overrides: Record<string, unknown> = {}): BurstDefinition {
  const preset = createBurstPreset(name)
  return normalizeBurst({ ...preset, ...overrides, layers: preset.layers.map((layer) => ({ ...layer, gravity: 0 })) })
}

export const BURST_LABELS: Record<BurstSlot, string> = {
  small: 'Missile hit',
  big: 'Bomb',
  car: 'Car wrecked',
  spark: 'Bullet hit',
}

/** What each kind of layer is coloured in the neon skin, from and to. */
const NEON_LAYERS: Record<string, [string, string]> = {
  flash: ['#ffffff', '#9ff3ff'],
  ring: ['#22d3ee', '#ff3df0'],
  spark: ['#e8fbff', '#ff3df0'],
  smoke: ['#3a1d5c', '#0a0614'],
  shard: ['#22d3ee', '#8b5cff'],
}

/** The neon skin's burst for a slot: the classic one's motion, in neon's light. */
function neonBurst(slot: BurstSlot): BurstDefinition {
  const base = classicBurst(slot)
  return normalizeBurst({
    ...base,
    palette: ['#ffffff', '#9ff3ff', '#22d3ee', '#8b5cff', '#ff3df0', '#3a1d5c', '#0a0614'],
    layers: base.layers.map((layer) => {
      // A bullet's hit is a small cold spark; the big blasts run from white through cyan to magenta.
      const [from, to] = slot === 'spark' && layer.kind === 'spark' ? ['#ffffff', '#22d3ee'] : (NEON_LAYERS[layer.kind] ?? NEON_LAYERS.spark!)
      return { ...layer, colorFrom: from, colorTo: to }
    }),
  })
}

/** The default for each slot in the skin that is on, and how much bigger than design size it is drawn. */
export function defaultBurst(slot: BurstSlot): BurstDefinition {
  return neon() ? neonBurst(slot) : classicBurst(slot)
}

function classicBurst(slot: BurstSlot): BurstDefinition {
  switch (slot) {
    case 'small': return flat('Blast', { name: 'Missile hit' })
    case 'big': return flat('Blast', { name: 'Bomb' })
    case 'car': return flat('Debris', { name: 'Car wrecked' })
    case 'spark': return flat('Sparkle', { name: 'Bullet hit' })
  }
}
export const BURST_SCALE: Record<BurstSlot, number> = { small: 1.7, big: 3.2, car: 2.6, spark: 0.45 }

export interface Live {
  runtime: BurstRuntime
  x: number
  y: number
  scale: number
}

export interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  size: number
  grow: number
  colour: string
  kind: 'smoke' | 'spark' | 'fire'
}

export interface Skid {
  x0: number
  y0: number
  x1: number
  y1: number
  age: number
}

/** A stretch of the ribbon of light a car leaves behind it, in the neon skin. */
export interface Trail {
  x0: number
  y0: number
  x1: number
  y1: number
  colour: string
  age: number
}
/** Seconds a stretch of trail lasts. */
export const TRAIL_LIFE = 0.9

export interface Scorch {
  x: number
  y: number
  r: number
  age: number
}

export interface Float {
  x: number
  y: number
  text: string
  colour: string
  age: number
}

const MAX_PARTICLES = 900
const MAX_SKIDS = 2400
const MAX_SCORCH = 60
const MAX_TRAILS = 1600

export interface Effects {
  burst(slot: BurstSlot, x: number, y: number, extra?: number): void
  puff(x: number, y: number, kind: Particle['kind'], vx?: number, vy?: number, size?: number): void
  sparks(x: number, y: number, count: number, colour?: string): void
  /** Sparks thrown one way, (dx, dy) a unit direction, or the other way as often: the spray off two cars grinding. */
  spray(x: number, y: number, count: number, dx: number, dy: number, colour?: string): void
  skid(x0: number, y0: number, x1: number, y1: number): void
  /** One more stretch of a car's ribbon of light. */
  trail(x0: number, y0: number, x1: number, y1: number, colour: string): void
  scorch(x: number, y: number, r: number): void
  float(x: number, y: number, text: string, colour: string): void
  advance(dt: number): void
  drawUnder(ctx: CanvasRenderingContext2D): void
  drawOver(ctx: CanvasRenderingContext2D): void
  use(workshop: Workshop): void
  /** The skin has changed: every burst nobody has redesigned takes the new skin's. */
  reskin(): void
  clear(): void
  /** What there is to draw, as it stands, for a renderer that is not the canvas one (the 3D view). */
  readonly live: readonly Live[]
  readonly particles: readonly Particle[]
  readonly skids: readonly Skid[]
  readonly trails: readonly Trail[]
  readonly scorches: readonly Scorch[]
  readonly floats: readonly Float[]
}

export function createEffects(): Effects {
  const designs = new Map<BurstSlot, BurstDefinition>()
  for (const slot of BURST_SLOTS) designs.set(slot, defaultBurst(slot))
  const live: Live[] = []
  const particles: Particle[] = []
  const skids: Skid[] = []
  const trails: Trail[] = []
  const scorches: Scorch[] = []
  const floats: Float[] = []
  let own: Workshop['bursts'] | null = null
  const fill = (): void => {
    for (const slot of BURST_SLOTS) designs.set(slot, own?.[slot] ? normalizeBurst(own[slot]) : defaultBurst(slot))
  }

  return {
    live,
    particles,
    skids,
    trails,
    scorches,
    floats,
    burst(slot, x, y, extra = 1) {
      const design = designs.get(slot)
      if (!design) return
      live.push({ runtime: createBurstRuntime(design, 0, 0), x, y, scale: BURST_SCALE[slot] * extra })
    },
    puff(x, y, kind, vx = 0, vy = 0, size = 8) {
      if (particles.length >= MAX_PARTICLES) particles.shift()
      const max = kind === 'smoke' ? 0.9 + Math.random() * 0.6 : kind === 'fire' ? 0.35 : 0.3
      particles.push({
        x, y, vx: vx + (Math.random() - 0.5) * 30, vy: vy + (Math.random() - 0.5) * 30,
        life: max, max, size, grow: kind === 'smoke' ? 22 : -8,
        colour: neon()
          // A violet haze for smoke; plasma for fire, mostly magenta with a white-blue lick.
          ? kind === 'smoke' ? '#33295e' : kind === 'fire' ? (Math.random() < 0.25 ? '#9ff3ff' : '#ff3df0') : '#9ff3ff'
          : kind === 'smoke' ? '#3a3a40' : kind === 'fire' ? '#ff8a2a' : '#ffe9a0',
        kind,
      })
    },
    sparks(x, y, count, colour = neon() ? '#9ff3ff' : '#ffe9a0') {
      for (let i = 0; i < count; i += 1) {
        if (particles.length >= MAX_PARTICLES) particles.shift()
        const a = Math.random() * Math.PI * 2
        const s = 120 + Math.random() * 380
        particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.25, max: 0.25, size: 2.5, grow: -6, colour, kind: 'spark' })
      }
    },
    spray(x, y, count, dx, dy, colour = '#ffd27a') {
      for (let i = 0; i < count; i += 1) {
        if (particles.length >= MAX_PARTICLES) particles.shift()
        const way = Math.random() < 0.5 ? 1 : -1
        const a = Math.atan2(dy * way, dx * way) + (Math.random() - 0.5) * 0.9
        const s = 200 + Math.random() * 420
        const life = 0.3 + Math.random() * 0.3
        particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life, max: life, size: 3.5 + Math.random() * 2, grow: -6, colour, kind: 'spark' })
      }
    },
    skid(x0, y0, x1, y1) {
      if (skids.length >= MAX_SKIDS) skids.shift()
      skids.push({ x0, y0, x1, y1, age: 0 })
    },
    trail(x0, y0, x1, y1, colour) {
      if (trails.length >= MAX_TRAILS) trails.shift()
      trails.push({ x0, y0, x1, y1, colour, age: 0 })
    },
    scorch(x, y, r) {
      if (scorches.length >= MAX_SCORCH) scorches.shift()
      scorches.push({ x, y, r, age: 0 })
    },
    float(x, y, text, colour) {
      floats.push({ x, y, text, colour, age: 0 })
    },
    advance(dt) {
      for (let i = live.length - 1; i >= 0; i -= 1) if (!advanceBurst(live[i]!.runtime, dt)) live.splice(i, 1)
      let kept = 0
      for (const p of particles) {
        p.life -= dt
        if (p.life <= 0) continue
        p.x += p.vx * dt
        p.y += p.vy * dt
        const drag = p.kind === 'spark' ? 4 : 1.6
        p.vx -= p.vx * drag * dt
        p.vy -= p.vy * drag * dt
        p.size = Math.max(0.5, p.size + p.grow * dt)
        particles[kept] = p
        kept += 1
      }
      particles.length = kept
      for (const s of skids) s.age += dt
      while (skids.length > 0 && skids[0]!.age > 25) skids.shift()
      for (const t of trails) t.age += dt
      while (trails.length > 0 && trails[0]!.age > TRAIL_LIFE) trails.shift()
      for (const s of scorches) s.age += dt
      while (scorches.length > 0 && scorches[0]!.age > 40) scorches.shift()
      for (const f of floats) f.age += dt
      while (floats.length > 0 && floats[0]!.age > 1.3) floats.shift()
    },
    drawUnder(ctx) {
      for (const s of scorches) {
        const fade = Math.max(0, 1 - s.age / 40)
        const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r)
        if (neon()) {
          // Burnt-in: black at the middle, a dying violet glow round it.
          g.addColorStop(0, `rgba(0,0,0,${0.7 * fade})`)
          g.addColorStop(0.55, `rgba(90,20,110,${0.3 * fade})`)
          g.addColorStop(1, 'rgba(90,20,110,0)')
        } else {
          g.addColorStop(0, `rgba(10,8,6,${0.55 * fade})`)
          g.addColorStop(1, 'rgba(10,8,6,0)')
        }
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.lineCap = 'round'
      // On the neon deck a skid is a faint line of cyan burnt into it, not a dark smear nobody would see.
      const glowing = neon()
      ctx.lineWidth = glowing ? 4 : 7
      for (const s of skids) {
        const fade = Math.max(0, 1 - s.age / 25)
        ctx.strokeStyle = glowing ? `rgba(34,211,238,${0.2 * fade})` : `rgba(20,16,12,${0.32 * fade})`
        ctx.beginPath()
        ctx.moveTo(s.x0, s.y0)
        ctx.lineTo(s.x1, s.y1)
        ctx.stroke()
      }
      // The ribbons of light behind the cars: a wide soft band and a bright core, fading from the far end.
      // Square ends: round ones overlap where two stretches meet, and the ribbon comes out beaded.
      ctx.lineCap = 'butt'
      for (const pass of [0, 1]) {
        ctx.lineWidth = pass === 0 ? 11 : 3.5
        for (const t of trails) {
          const fade = Math.max(0, 1 - t.age / TRAIL_LIFE)
          ctx.globalAlpha = (pass === 0 ? 0.16 : 0.85) * fade
          ctx.strokeStyle = t.colour
          ctx.beginPath()
          ctx.moveTo(t.x0, t.y0)
          ctx.lineTo(t.x1, t.y1)
          ctx.stroke()
        }
      }
      ctx.globalAlpha = 1
    },
    drawOver(ctx) {
      for (const p of particles) {
        const t = p.life / p.max
        ctx.globalAlpha = p.kind === 'smoke' ? 0.5 * t : t
        ctx.fillStyle = p.colour
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
      for (const b of live) {
        ctx.save()
        ctx.translate(b.x, b.y)
        drawBurst(ctx, burstFrame(b.runtime), { scale: b.scale })
        ctx.restore()
      }
      ctx.textAlign = 'center'
      ctx.font = '800 20px system-ui, sans-serif'
      for (const f of floats) {
        ctx.globalAlpha = Math.max(0, 1 - f.age / 1.3)
        ctx.fillStyle = '#000'
        ctx.fillText(f.text, f.x + 2, f.y - f.age * 50 + 2)
        ctx.fillStyle = f.colour
        ctx.fillText(f.text, f.x, f.y - f.age * 50)
      }
      ctx.globalAlpha = 1
    },
    use(workshop) {
      own = workshop.bursts
      fill()
    },
    reskin: fill,
    clear() {
      live.length = 0
      particles.length = 0
      skids.length = 0
      trails.length = 0
      scorches.length = 0
      floats.length = 0
    },
  }
}
