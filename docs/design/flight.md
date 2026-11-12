# Flying animals (design only)

> Status: **proposal**, nothing is built. The look sheet is `flight-sheet.html` (open it in a
> browser; a picture of it is committed beside it). The simulation of flight waits for the
> owner's choice of look, and for the needs (`needs.md`) to be tuned.

## Why flight is a trade-off, like everything else

A flying species gains **reach and escape**: it crosses water and mountains, sees far, gets
to distant lakes and springs, and most ground hunters cannot catch it. It pays in **energy
and size**: a step in the air costs more per cell than on the ground, wings add weight and
upkeep, and a flyer cannot be big (a ceiling on mass). It is also exposed to the weather, and
a hunter that flies is a different kind of predator.

Proposed, when built (all under the needs' switches, off by default):

| Part | Rule |
|---|---|
| Gene | `WINGS` in [0, 1]; 0 is a ground animal. A body with wings above a threshold can lift off |
| Mass | a ceiling on `mass` that falls as `WINGS` rises (a big body cannot fly) |
| Energy | a fixed horizontal cost per cell, plus the altitude rules below; it rests (lands) when it has nothing to do |
| Needs | water and food are reached over any terrain; the terrain cost (`needs.md` §16) does not apply in the air |
| Danger | ground hunters cannot take a flyer in the air; a hunter with wings can |

## Altitude: the owner's rule (2026-11-12)

Horizontal movement costs a **fixed** amount per cell, wherever it flies: the ground's slope and
forest (`needs.md` §17) do not apply in the air. Altitude is the second axis: **the higher a
flyer is, the safer it is from others, and the dearer it is to be there.**

Each flyer has an altitude `z` in [0, 1] (0 on the ground; the renderer shows it as the sprite's
lift and its shadow, see the sheet). The proposed rules, all under the needs' switches:

| Rule | Form | Why |
|---|---|---|
| Horizontal | `fly_cost × mass^0.75` per cell, fixed | the owner's rule; no terrain in the air |
| Climbing | `climb_cost × mass × Δz`, only upward; coming down is free (or a glide) | going up is work against weight |
| **Staying up** | `hold_cost × mass^0.75 × z²` per hour | **needed**: if only the climb cost, a flyer would pay once and stay at the top for ever; this is what makes a middle altitude the best answer |
| Safety | ground hunters' kill chance × `(1 − safe × z)`; 0 effect on a hunter that flies | height is refuge, as a mountain is for a climber |
| Landing | grazing, drinking and scavenging need `z` near 0 | so a flyer must come down to live, and is exposed when it does |

The trade-off has an inside optimum: low is cheap and exposed, high is safe and costs the most to
reach and to hold. Who goes where is then a matter of the body (a small light flyer holds height
cheaply) and of the moment (up when a hunter is near, down to drink).

**What controls `z`.** Not the brain at first. The brain steers two outputs (x, y), and a third
would widen every brain again (as the water and the ground senses did). Proposed: altitude follows a
simple policy with a gene (`CAUTION`): it climbs to a height that rises with the nearest threat
sensed and falls as hunger or thirst press, and lands to eat or drink. The gene is what evolves.
If that is not enough, a third brain output is the next step.

**Cost to build.** Altitude is a new per-creature value that is saved (a schema change, only with
flight on), a field on the wire for the renderer, and a change to `kill_chance` and to the senses
(a flyer sees farther from height). It comes after the needs are tuned and the look is chosen.

## The four looks (see `flight-sheet.html`)

- **A, feathered flyer.** A level body, two feathered wings that sweep, a tail and a beak.
  Reads well at small sizes; the safest choice.
- **B, membrane wings.** Skin stretched between long limbs. It would reuse the limbs the genome
  already has, but it is the weakest of the four in the sketch.
- **C, insect wings.** A thin body, two pairs of clear wings that blur when they beat. Small and
  quick; hovering comes naturally.
- **D, glider.** No separate wings: the body itself is a broad flat blade that ripples at its edge.
  Big shadow, calm movement, nothing to flap. Reads very clearly.

In all four, altitude is read from the **shadow** on the ground: the higher the animal, the
smaller and fainter the shadow and the further it falls from the body.

## Open questions for the owner

0. Altitude as a continuous value (shown in bands: ground, low, high) or as three layers only? Continuous is no harder and keeps the optimum smooth.
1. Which look, or which mix? (One body plan per species is a rule of R2: a species is A, C or D.)
2. Is a flyer allowed to be a predator, or are flyers grazers and scavengers only at first?
3. Do flyers share the ground species' bestiary page, with a flying mark, or get their own section?
