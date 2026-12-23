// Confetti for the end of a match: a burst from behind the results box, a
// cannon from each side a moment later, then a drizzle that thins out. It
// draws on its own canvas over the results screen and stops by itself, or as
// soon as that screen is hidden. Presentation only, so it may use Math.random.

interface Piece {
  x: number
  y: number
  vx: number
  vy: number
  /** Turning, and the flip that makes a paper square flutter. */
  angle: number
  spin: number
  flip: number
  flipRate: number
  w: number
  h: number
  colour: string
  life: number
}

const GRAVITY = 900
const DRAG = 1.6
const MAX_PIECES = 700

export interface CelebrateOptions {
  /** The colours to throw, as CSS colours. */
  colours: readonly string[]
  /** 1 for a win; less for a draw, which gets a polite shower. */
  strength: number
  /** Where the box sits on the canvas, in CSS pixels: the first burst comes from behind it. */
  from: { x: number; y: number }
}

/** Throw confetti on `canvas` until it settles or the canvas is hidden. Returns a function that stops it at once. */
export function celebrate(canvas: HTMLCanvasElement, options: CelebrateOptions): () => void {
  const ctx = canvas.getContext('2d')
  if (!ctx || options.colours.length === 0) return () => {}
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const width = canvas.clientWidth || window.innerWidth
  const height = canvas.clientHeight || window.innerHeight
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  const pieces: Piece[] = []
  const pick = () => options.colours[Math.floor(Math.random() * options.colours.length)]!

  const throwFrom = (x: number, y: number, count: number, angle: number, spread: number, speed: number) => {
    for (let i = 0; i < count && pieces.length < MAX_PIECES; i += 1) {
      const a = angle + (Math.random() - 0.5) * spread
      const v = speed * (0.45 + Math.random() * 0.75)
      pieces.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 14,
        flip: Math.random() * Math.PI * 2,
        flipRate: 6 + Math.random() * 10,
        w: 6 + Math.random() * 7,
        h: 9 + Math.random() * 9,
        colour: pick(),
        life: 3.5 + Math.random() * 2.5,
      })
    }
  }

  const strength = Math.max(0.1, options.strength)
  // The burst: every way out of the box, upward most.
  throwFrom(options.from.x, options.from.y, Math.round(180 * strength), -Math.PI / 2, Math.PI * 2, 1100)
  const timers: number[] = []
  // The cannons, from the bottom corners, aimed in over the box.
  timers.push(window.setTimeout(() => {
    throwFrom(0, height, Math.round(110 * strength), -Math.PI / 3.2, 0.5, 1700)
    throwFrom(width, height, Math.round(110 * strength), -Math.PI + Math.PI / 3.2, 0.5, 1700)
  }, 420))
  // A second burst behind the title, smaller.
  timers.push(window.setTimeout(() => throwFrom(options.from.x, options.from.y - 60, Math.round(90 * strength), -Math.PI / 2, Math.PI * 1.2, 900), 1100))

  let drizzle = 4.5 * strength
  let last = performance.now()
  let frame = 0
  let stopped = false

  const stop = () => {
    stopped = true
    cancelAnimationFrame(frame)
    for (const timer of timers) window.clearTimeout(timer)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
  }

  const tick = (now: number) => {
    if (stopped) return
    if (canvas.closest('[hidden]')) return stop()
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    // Paper drifting down from the top for a few seconds, thinner as it goes.
    if (drizzle > 0) {
      drizzle -= dt
      const rate = 60 * Math.min(1, drizzle / 2)
      for (let n = Math.random() < rate * dt ? 1 : 0; n > 0; n -= 1) throwFrom(Math.random() * width, -20, 1, Math.PI / 2, 0.6, 120)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)
    for (let i = pieces.length - 1; i >= 0; i -= 1) {
      const p = pieces[i]!
      p.life -= dt
      p.vx -= p.vx * DRAG * dt
      p.vy += (GRAVITY - p.vy * DRAG * 1.2) * dt
      // Paper flutters sideways as it falls.
      p.x += (p.vx + Math.sin(p.flip) * 40) * dt
      p.y += p.vy * dt
      p.angle += p.spin * dt
      p.flip += p.flipRate * dt
      if (p.life <= 0 || p.y > height + 40) {
        pieces.splice(i, 1)
        continue
      }
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.angle)
      ctx.scale(1, Math.cos(p.flip))
      ctx.globalAlpha = Math.min(1, p.life * 1.5)
      ctx.fillStyle = p.colour
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h)
      ctx.restore()
    }
    if (pieces.length === 0 && drizzle <= 0 && timers.length > 0 && now - startedAt > 1500) return stop()
    frame = requestAnimationFrame(tick)
  }
  const startedAt = performance.now()
  frame = requestAnimationFrame(tick)
  return stop
}
