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
| Energy | an air step costs `fly_cost × mass^0.75`, above a ground step; it rests (lands) when it has nothing to do |
| Needs | water and food are reached over any terrain; the terrain cost (`needs.md` §16) does not apply in the air |
| Danger | ground hunters cannot take a flyer in the air; a hunter with wings can |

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

1. Which look, or which mix? (One body plan per species is a rule of R2: a species is A, C or D.)
2. Is a flyer allowed to be a predator, or are flyers grazers and scavengers only at first?
3. Do flyers share the ground species' bestiary page, with a flying mark, or get their own section?
