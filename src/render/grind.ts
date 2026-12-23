// THE GRIND: metal on metal while two cars rub along each other.
//
// One continuous voice, like the engine note: white noise through a band-pass
// that rings like sheet steel, a second narrower band for the squeal, and a
// fast, uneven flutter on the volume for the judder of panels catching and
// letting go. `update` sets how hard the loudest contact is grinding (0 for
// none) and how fast it slides, which raises the pitch. Presentation only: the
// renderer works the contact out from the state it draws.

export interface GrindSound {
  /** Unlock audio; call from a user gesture, as the sfx player's resume is. */
  resume(): Promise<void>
  /** Once a frame: `level` 0 to 1 (already scaled by distance and the master volume), `slide` the rubbing speed in pixels a second. */
  update(level: number, slide: number): void
  /** Silence at once. */
  hush(): void
}

/** How loud a full grind sits among the effects. */
const LEVEL = 0.5

export function createGrindSound(): GrindSound {
  let ctx: AudioContext | null = null
  let gain: GainNode | null = null
  let body: BiquadFilterNode | null = null
  let squeal: BiquadFilterNode | null = null
  let flutter: OscillatorNode | null = null

  function build(): AudioContext | null {
    if (ctx) return ctx
    const Ctor = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext
    if (!Ctor) return null
    const audio = new Ctor()
    ctx = audio
    // Two seconds of noise, looped: long enough that the loop is never heard.
    const length = audio.sampleRate * 2
    const buffer = audio.createBuffer(1, length, audio.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1
    const noise = audio.createBufferSource()
    noise.buffer = buffer
    noise.loop = true

    body = audio.createBiquadFilter()
    body.type = 'bandpass'
    body.frequency.value = 900
    body.Q.value = 3
    squeal = audio.createBiquadFilter()
    squeal.type = 'bandpass'
    squeal.frequency.value = 3200
    squeal.Q.value = 18
    const squealLevel = audio.createGain()
    squealLevel.gain.value = 2.2

    gain = audio.createGain()
    gain.gain.value = 0
    // The judder: a square wave, out of step with itself, rocking the volume.
    const judder = audio.createGain()
    judder.gain.value = 0.7
    flutter = audio.createOscillator()
    flutter.type = 'square'
    flutter.frequency.value = 23
    const depth = audio.createGain()
    depth.gain.value = 0.3
    flutter.connect(depth)
    depth.connect(judder.gain)

    noise.connect(body)
    noise.connect(squeal)
    squeal.connect(squealLevel)
    body.connect(judder)
    squealLevel.connect(judder)
    judder.connect(gain)
    gain.connect(audio.destination)
    noise.start()
    flutter.start()
    return audio
  }

  return {
    async resume() {
      const audio = build()
      if (audio && audio.state !== 'running') await audio.resume().catch(() => undefined)
    },

    update(level, slide) {
      const audio = ctx
      if (!audio || !gain || !body || !squeal || !flutter || audio.state !== 'running') return
      const now = audio.currentTime
      const on = Math.max(0, Math.min(1, level))
      // Quick to bite, a little slower to let go, so a grind that flickers holds together.
      gain.gain.setTargetAtTime(on * LEVEL, now, on > 0 ? 0.03 : 0.08)
      if (on <= 0) return
      const fast = Math.min(1, slide / 700)
      body.frequency.setTargetAtTime(600 + 900 * fast, now, 0.05)
      squeal.frequency.setTargetAtTime(2400 + 1800 * fast + Math.random() * 300, now, 0.04)
      flutter.frequency.setTargetAtTime(14 + 26 * fast + Math.random() * 6, now, 0.03)
    },

    hush() {
      if (ctx && gain) gain.gain.setTargetAtTime(0, ctx.currentTime, 0.02)
    },
  }
}
