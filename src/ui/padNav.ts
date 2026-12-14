// MENUS BY GAMEPAD: any pad moves round whatever screen is up.
//
// GameBase's input reads pads for driving; moving through a page of buttons
// is this game's own. The pad speaks in the keys the screens already answer:
// the d-pad or left stick is the arrow keys, B is Esc, Start is Esc in a
// match (pause) and Enter on the title and the menu. Where a screen does not
// take an arrow itself, focus moves to the nearest control that way, and
// left and right on a slider or a list change its value. A presses the
// focused control.
//
// Pads are polled every frame for edges, during play too, so a button already
// held for gas when a screen opens is not a press. Presses in the first moment
// of a new screen are dropped for the same reason: A held through the finish
// must not press Again.

const DPAD = { up: 12, down: 13, left: 14, right: 15 } as const
const A = 0
const B = 1
const START = 9
const STICK = 0.55
const FIRST_REPEAT_MS = 380
const REPEAT_MS = 130
const SETTLE_MS = 350

type Dir = keyof typeof DPAD

const ARROWS: Record<Dir, string> = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }

const FOCUSABLE = 'button, a[href], input:not([type="hidden"]), select, [tabindex]:not([tabindex="-1"])'

export interface PadNavOptions {
  /** The screen up now, or null while a match is being played. */
  screen(): HTMLElement | null
  /**
   * Screens with keys of their own (the title and the menu): the pad sends
   * them arrows and Enter as keys. Elsewhere it moves focus itself, since in a
   * match the arrows are also driving keys and the driving input claims them.
   */
  ownKeys(screen: HTMLElement): boolean
}

interface PadState {
  buttons: boolean[]
  dir: Dir | null
  repeatAt: number
}

export function startPadNav(options: PadNavOptions): void {
  const pads = new Map<string, PadState>()
  let lastScreen: HTMLElement | null = null
  let settleUntil = 0
  let running = false

  function key(code: string, target: EventTarget): boolean {
    const event = new KeyboardEvent('keydown', { code, key: code.startsWith('Arrow') ? code : code === 'Escape' ? 'Escape' : 'Enter', bubbles: true, cancelable: true })
    return !target.dispatchEvent(event)
  }

  function focusIn(screen: HTMLElement): HTMLElement | null {
    const active = document.activeElement as HTMLElement | null
    return active && active !== document.body && screen.contains(active) ? active : null
  }

  function candidates(screen: HTMLElement): HTMLElement[] {
    return [...screen.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) =>
      el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0 && !el.closest('[hidden]'))
  }

  function focus(el: HTMLElement): void {
    // focusVisible: the ring shows even if the mouse was the last thing used.
    el.focus({ preventScroll: false, focusVisible: true } as FocusOptions)
    el.scrollIntoView({ block: 'nearest' })
  }

  /** The nearest control wholly that way: closest along the direction, then least off to the side. */
  function nearest(from: HTMLElement, dir: Dir, all: HTMLElement[]): HTMLElement | null {
    // A control inside a [data-pad-group] (a ◀ label ▶ bar) is placed as the
    // whole bar, going from it and coming to it.
    const box = (el: HTMLElement) => (el.closest<HTMLElement>('[data-pad-group]') ?? el).getBoundingClientRect()
    const group = from.closest<HTMLElement>('[data-pad-group]')
    const a = box(from)
    const ax = a.left + a.width / 2
    const ay = a.top + a.height / 2
    let best: HTMLElement | null = null
    let bestScore = Infinity
    for (const el of all) {
      if (el === from || (group && group.contains(el))) continue
      const b = box(el)
      const dx = b.left + b.width / 2 - ax
      const dy = b.top + b.height / 2 - ay
      // Past the near edge, not merely a centre a little further over: a
      // stacked button nudged sideways is not to the right of its neighbour.
      const along = dir === 'up' ? a.top - b.bottom : dir === 'down' ? b.top - a.bottom : dir === 'left' ? a.left - b.right : b.left - a.right
      const side = dir === 'up' || dir === 'down' ? Math.abs(dx) : Math.abs(dy)
      if (along < -4) continue
      const score = along + side * 2
      if (score < bestScore) {
        bestScore = score
        best = el
      }
    }
    return best
  }

  function step(el: HTMLElement, by: number): boolean {
    if (el instanceof HTMLInputElement && el.type === 'range') {
      if (by > 0) el.stepUp()
      else el.stepDown()
    } else if (el instanceof HTMLSelectElement && el.options.length > 0) {
      el.selectedIndex = Math.max(0, Math.min(el.options.length - 1, el.selectedIndex + by))
    } else {
      return false
    }
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  }

  function move(screen: HTMLElement, dir: Dir): void {
    const active = focusIn(screen)
    if (active && (dir === 'left' || dir === 'right') && step(active, dir === 'left' ? -1 : 1)) return
    if (options.ownKeys(screen) && key(ARROWS[dir], active ?? document.body)) return
    const all = candidates(screen)
    const next = active ? nearest(active, dir, all) : all[0]
    if (next) focus(next)
  }

  function confirm(screen: HTMLElement): void {
    const active = focusIn(screen)
    if (active) {
      if (active instanceof HTMLInputElement && active.type === 'range') return
      active.click()
      return
    }
    if (options.ownKeys(screen)) {
      key('Enter', document.body)
      return
    }
    const first = candidates(screen)[0]
    if (first) focus(first)
  }

  function frame(): void {
    const now = performance.now()
    const screen = options.screen()
    if (screen !== lastScreen) {
      lastScreen = screen
      settleUntil = now + SETTLE_MS
      // A screen opened with a pad in hand starts on its first control.
      if (screen && !focusIn(screen)) candidates(screen)[0]?.focus({ preventScroll: true })
    }
    const live = navigator.getGamepads ? [...navigator.getGamepads()].filter((p): p is Gamepad => !!p?.connected) : []
    for (const pad of live) {
      const id = `${pad.index}:${pad.id}`
      const was = pads.get(id) ?? { buttons: [], dir: null, repeatAt: 0 }
      const down = pad.buttons.map((b) => b.pressed)
      const pressed = (i: number) => !!down[i] && !was.buttons[i]
      const x = pad.axes[0] ?? 0
      const y = pad.axes[1] ?? 0
      let dir: Dir | null = null
      for (const d of Object.keys(DPAD) as Dir[]) if (down[DPAD[d]]) dir = d
      if (!dir && Math.max(Math.abs(x), Math.abs(y)) > STICK) dir = Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : y < 0 ? 'up' : 'down'
      const settled = now >= settleUntil
      if (settled) {
        if (pressed(START)) {
          if (screen && options.ownKeys(screen)) confirm(screen)
          else key('Escape', document.body)
        } else if (screen && pressed(A)) {
          confirm(screen)
        } else if (screen && pressed(B)) {
          key('Escape', document.body)
        }
      }
      let repeatAt = was.repeatAt
      if (!dir) {
        repeatAt = 0
      } else if (dir !== was.dir) {
        if (screen && settled) move(screen, dir)
        repeatAt = now + FIRST_REPEAT_MS
      } else if (now >= repeatAt) {
        if (screen && settled) move(screen, dir)
        repeatAt = now + REPEAT_MS
      }
      pads.set(id, { buttons: down, dir, repeatAt })
    }
    if (live.length === 0) {
      pads.clear()
      running = false
      return
    }
    requestAnimationFrame(frame)
  }

  function wake(): void {
    if (running) return
    running = true
    requestAnimationFrame(frame)
  }

  window.addEventListener('gamepadconnected', wake)
  // A pad already plugged in shows up only once a button is pressed; Chrome then fires gamepadconnected.
  if (navigator.getGamepads && [...navigator.getGamepads()].some((p) => p?.connected)) wake()
}
