// Every noise the game makes, as GameBase sound-effect definitions: data,
// synthesized and cached, with no audio files. Each slot starts as one of
// the synth's presets and can be redesigned in the workshop.

import { createSfxPlayer, createSfxPreset, normalizeSfx, type SfxDefinition } from '@ccllc/arcade/sfx'
import { SOUND_SLOTS, type SoundSlot, type Workshop } from '../store.js'

/** What each slot sounds like before anyone changes it: a preset and a seed. */
export const DEFAULT_SOUNDS: Record<SoundSlot, [string, number]> = {
  gun: ['Laser', 11],
  spread: ['Laser', 4],
  missile: ['Powerup', 9],
  bomb: ['Blip', 6],
  oil: ['Jump', 5],
  nitro: ['Powerup', 3],
  boom: ['Explosion', 2],
  wreck: ['Explosion', 8],
  hit: ['Hit', 3],
  pickup: ['Coin', 4],
  gas: ['Coin', 12],
  lowfuel: ['Blip', 14],
  empty: ['Buzzer', 2],
  cough: ['Explosion', 13],
  flame: ['Explosion', 21],
  mine: ['Blip', 9],
  emp: ['Powerup', 15],
  crash: ['Hit', 10],
  count: ['Blip', 1],
  score: ['Powerup', 7],
  grab: ['Jump', 9],
}

export const SOUND_LABELS: Record<SoundSlot, string> = {
  gun: 'Gun',
  spread: 'Spread shot',
  missile: 'Missile launch',
  bomb: 'Bomb dropped',
  oil: 'Oil dropped',
  nitro: 'Nitro',
  boom: 'Explosion',
  wreck: 'Car wrecked',
  hit: 'Hit',
  pickup: 'Weapon picked up',
  gas: 'Gas picked up',
  lowfuel: 'Low on gas',
  empty: 'Tank empty, on fumes',
  cough: 'Engine coughs',
  flame: 'Flamethrower',
  mine: 'Mine dropped',
  emp: 'EMP pulse',
  crash: 'Cars collide',
  count: 'Countdown',
  score: 'Scored',
  grab: 'Flag or crate taken',
}

export function defaultSound(slot: SoundSlot): SfxDefinition {
  const [preset, seed] = DEFAULT_SOUNDS[slot]
  const sound = createSfxPreset(preset, seed)
  // The gun fires several times a second: keep it short and a little quieter.
  if (slot === 'gun') return normalizeSfx({ ...sound, volume: Math.min(sound.volume ?? 0.5, 0.35) })
  // A backfire, not a blast: short and soft.
  if (slot === 'cough') return normalizeSfx({ ...sound, volume: Math.min(sound.volume ?? 0.5, 0.3) })
  if (slot === 'flame') return normalizeSfx({ ...sound, volume: Math.min(sound.volume ?? 0.5, 0.22) })
  return sound
}

export interface Sounds {
  play(slot: SoundSlot, volume?: number): void
  setVolume(volume: number): void
  resume(): Promise<void>
  use(workshop: Workshop): void
}

export function createSounds(): Sounds {
  const player = createSfxPlayer({ masterGain: 0.7 })
  const table = new Map<SoundSlot, SfxDefinition>()
  for (const slot of SOUND_SLOTS) table.set(slot, defaultSound(slot))
  // Rapid fire from two cars would stack dozens of copies; one per slot per 40 ms is plenty.
  const last = new Map<SoundSlot, number>()

  return {
    play(slot, volume = 1) {
      if (volume <= 0.02) return
      const now = performance.now()
      if (now - (last.get(slot) ?? -1e9) < 40) return
      last.set(slot, now)
      const sound = table.get(slot)
      if (sound) player.play(sound, { volume })
    },
    setVolume(volume) {
      player.setMasterGain(volume)
    },
    resume: () => player.resume(),
    use(workshop) {
      for (const slot of SOUND_SLOTS) table.set(slot, workshop.sounds[slot] ? normalizeSfx(workshop.sounds[slot]) : defaultSound(slot))
    },
  }
}
