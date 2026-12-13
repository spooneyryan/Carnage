# Future ideas

Ideas for Carnage that are wanted but not built. Nothing here is scheduled.
When one is built, move it to "Built" at the end and record what was done.
The numbers stay as they are, gaps and all: they are how the ideas are asked
for ("do items 1, 3 and 5").

A note for whoever builds these: anything that changes how the game plays
lives in `src/sim`. It has to stay deterministic and must bump
`RULES_VERSION` (see `AGENTS.md`, "This game"). Anything that only changes
what one player sees or hears stays outside the simulation and needs no bump.

## Playing

1. **A stronger computer driver.** `src/bot.ts` finds gas and weapons and
   shoots, but in a long bot-against-bot match it scores rarely and often runs
   dry. It could plan a route around rock (the arena is a grid; a path search
   over passable tiles is cheap), lead its shots, and save its missiles for
   when it has a clear line.
2. **More weapons.** Ideas: a flamethrower (short cone, burns over time), mines
   that stay until driven over, a ram plate, a shield pickup, an EMP that
   stalls the other car's engine for a second. Each is a `PickupKind`, a line
   in the pickup tables in `sim.ts`, an icon in `render/art.ts`, a sound slot
   and a rules entry.
3. **Engine sound.** A continuous engine note that follows each car's speed
   and throttle. GameBase's sfx module plays one-shots; this would need a
   looping voice.
4. **Zoom and pan in a match.** The camera is fixed to the zoom chosen under
   Display. A key or the wheel to pull back for a look round, as Burrow Brawl
   has.

## Online

5. **Car art over the network.** The workshop's cars are local: the other
   player sees their own. The host's car art could travel in the payload
   (`src/sim/setup.ts`), with a size limit, so each player sees the other's
   car as its owner drew it.
6. **Player names in the match.** Names are asked for when hosting, but the
   HUD and results say "You" and "They". They could travel with the setup.

## Making things

7. **A terrain preview in the editor.** The editor draws each tile in a flat
   colour; the game paints textured ground (`render/terrain.ts`). A toggle to
   see the arena as the game draws it.
8. **Arenas sent with a match.** A saved arena already travels online with the
   host's setup. A list of arenas shared by link could become a browsable
   gallery.

## Ways to win

Every match today is a deathmatch: first to `killsToWin`, or most kills at
the time limit. These are other goals for a match. Kills would still matter
in all of them, since a wrecked car drops what it carries and spends the
respawn wait out of play, but the score would be something else.

9. **A choice of mode, which the other ideas here need.** A `mode` beside
   `arena` and `rules` in `MatchSetup` (`src/sim/setup.ts`), so it travels
   online with the setup, and a way to pick it under New match. Each mode
   needs four things: how it is scored and won (where `sim.ts` checks
   `killsToWin` today), what the HUD shows instead of the kill count, which
   rules apply (a "Score to win" beside "Kills to win", and each mode's own
   numbers in their own group), and what the computer driver does in it.
   An arena would also say which modes it suits: each mode below needs spots
   of its own, which the editor would place with new tools and its checks
   would test (can both cars reach every goal, are the two sides fair?).
   Built-in arenas would need those spots added to them.

10. **Collect N.** Tokens (coins, skulls, scrap) appear on their own spots
    or anywhere open, and the first car to pick up ten wins (a rule sets
    how many). The simplest new mode, and the one to build first. Choices to
    make:
    - Does a wrecked car drop some of what it has, scattered where it died,
      so a kill steals the lead? (Probably: otherwise the two cars just race
      for tokens and never fight.)
    - Do tokens appear at a steady rate, or more at the shrine, so the narrow
      path matters?
    - Fuel: with tokens to chase, does running dry need tuning down?

11. **Haul it home.** Crates (or barrels, or scrap) appear in the middle of
    the field. Driving over one hitches it behind the car on a short tow
    line, and it trails and swings as the car turns. Drop it on your own
    target zone to score. The other car can shoot the line or the crate to
    knock it loose, and a hit crate is left where it fell for either car to
    take. Choices and questions:
    - One crate at a time, or a chain of them, where each one more makes the
      car slower and the turns wider?
    - Does a crate take hits, so it can be shot to pieces instead of stolen?
    - The physics is the new part: a towed body on a rope. Like everything
      in `src/sim` it has to come out the same on both machines (GameBase's
      trig, nothing from the clock), and it is worth building as a small
      standalone piece with its own tests before the mode around it.
    - Where are the targets? One per side, placed in the editor, and the
      checks keep the distances fair.

12. **Capture the flag.** Each side has a flag at its base. Drive over the
    other car's flag to take it; take it back to your own base, while your
    own flag is home, to score. Shooting the carrier hard enough (or
    wrecking it) drops the flag, and the owner returns it by driving over
    it, or it goes home by itself after some seconds. A lot of this is the
    haul mode above with one item per side, so build that first and this
    reuses the carrying, dropping and target zones. Choices:
    - Does carrying the flag slow the car, or stop it using nitro?
    - Can a carrier fire? (Probably, but maybe forwards only.)
    - First to three captures, or most captures at the time limit.

13. **Control the bases.** A few pads around the field, each starting grey.
    Parking on one for a few seconds (a rule sets how long) turns it your
    colour; if the other car is on it too, nothing changes until one of you
    leaves or is wrecked. Each pad you hold earns points over time, and the
    first to a score wins (or the most at the time limit). Choices:
    - Parking to capture, or flip by driving over? Parking is the better
      game: it makes a car a target and a fight happen.
    - Does a pad have to be made neutral before it can be yours (the other
      car's colour, then grey, then yours)?
    - An odd number of pads, so one side is always ahead, and one of them
      down the narrow path to the shrine would be the one worth fighting
      over.

## Built

Moved out of the list above when they were done.
