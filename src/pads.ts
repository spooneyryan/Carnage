/**
 * Which controller belongs to which player. (From Pang, with its tests.)
 *
 * Not simply `getGamepads()[seat]`, and the reason is the bug this replaces:
 * that array is indexed by CONNECTION SLOT, not by how many pads are plugged
 * in. One controller commonly sits at slot 1 with nothing in slot 0, so
 * reading `pads[0]` handed player one an empty slot and gave the only
 * controller to player two — detected, named in the readout, and driving the
 * wrong ship.
 *
 * Counting the connected pads instead fixes that and buys a worse habit:
 * unplug player one's controller and player two's is promoted into the empty
 * seat mid-game. So a seat CLAIMS a pad and keeps it. A claim survives the
 * other pad leaving, and survives its own pad leaving and coming back — a
 * controller that sleeps, or a cable knocked out and pushed in again, returns
 * to the player who was using it even when the browser gives it a new slot.
 *
 * A pad is claimed by identity and slot together, so two controllers of the
 * same model keep their own seats rather than swapping when one drops.
 */

interface Claim {
  index: number
  id: string
}

export interface PadSeats {
  /** The `getGamepads` function this seat's `createInput` should read. */
  forSeat(seat: number): () => (Gamepad | null)[]
  /** What each seat holds right now, for a readout. Empty string for none. */
  names(): string[]
}

/**
 * @param seatCount How many players can hold a controller.
 * @param read Where pads come from. Injected so the rules above are testable
 *        without a browser or a controller.
 */
export function createPadSeats(
  seatCount: number,
  read: () => ArrayLike<Gamepad | null> = () => navigator.getGamepads?.() ?? [],
): PadSeats {
  const claims: (Claim | null)[] = Array.from({ length: seatCount }, () => null)

  /**
   * Recomputed per poll rather than cached: the browser hands back fresh
   * Gamepad objects on every call, so last frame's are already stale.
   */
  const assign = (): (Gamepad | null)[] => {
    const live: Gamepad[] = []
    for (const pad of Array.from(read())) if (pad?.connected) live.push(pad)

    const seats: (Gamepad | null)[] = Array.from({ length: seatCount }, () => null)
    const taken = new Set<number>()

    const claimedElsewhere = (seat: number, pad: Gamepad): boolean =>
      claims.some((claim, other) =>
        other !== seat && claim !== null && claim.index === pad.index && claim.id === pad.id)

    // Standing claims first, so a seat keeps the controller it started with
    // even when the pads around it come and go.
    claims.forEach((claim, seat) => {
      if (!claim) return
      const exact = live.find((pad) => pad.index === claim.index && pad.id === claim.id)
      const returned = exact ?? live.find((pad) =>
        pad.id === claim.id && !taken.has(pad.index) && !claimedElsewhere(seat, pad))
      if (!returned) return
      seats[seat] = returned
      taken.add(returned.index)
      claims[seat] = { index: returned.index, id: returned.id }
    })

    // Then an unspoken-for pad goes to the lowest seat still empty-handed.
    for (let seat = 0; seat < seatCount; seat += 1) {
      if (seats[seat]) continue
      const free = live.find((pad) => !taken.has(pad.index))
      if (!free) break
      seats[seat] = free
      taken.add(free.index)
      claims[seat] = { index: free.index, id: free.id }
    }

    return seats
  }

  return {
    forSeat(seat) {
      return () => [assign()[seat] ?? null]
    },
    names() {
      return assign().map((pad) => pad?.id ?? '')
    },
  }
}
