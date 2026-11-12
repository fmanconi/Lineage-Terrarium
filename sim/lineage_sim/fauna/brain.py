"""The creature brain: a small neural net that steers.

Senses in, a steering vector out::

    steer = tanh(direct · senses + out · tanh(hidden · senses + hidden_bias) + out_bias)

The direct connections carry the instincts a founder arrives with (go to food, flee
threats, stay on land…); the hidden layer lets evolution make behaviour depend on state,
for example hunt only when hungry. All weights are inherited and mutate.

Lifetime learning (M5) tunes how strongly a creature follows each of its directional
senses (`FOLLOWED`: food, prey, threat, mate, land, its own kind, low and woody plants).
A learned gain adds to both of a sense's direct weights (x from x, y from y): every
sense is a direction on the map, so a gain is the only thing about it worth learning on
an island with no preferred compass direction. Learning is node perturbation, a form of
REINFORCE: noise is added to the steering drive, an eligibility trace accumulates noise
· sensed direction for every gain, and the update moves each gain along its trace in
proportion to how much better than usual the creature is doing (its reward minus a
running baseline). Learned gains are kept apart from the innate weights and are not
inherited.

Needs (ADR 0026): with ``[needs] enabled`` the brain has three more inputs, ``WATER`` and
``WATER_X/Y``, after the 22 it always had (`NEEDS_SENSE_COUNT` instead of `SENSE_COUNT`). The
layout of the weights follows the number of senses, so every function here reads it from
the arrays it is given; a world with the needs off keeps its 22-sense brains bit for bit.
`widen` gives an old brain the new inputs with zero weights (`narrow` takes them away).
Thirst is not a learned gain: the learned arrays keep their size.
"""

from __future__ import annotations

from enum import IntEnum

import numpy as np
from numpy.random import Generator
from numpy.typing import NDArray

from lineage_sim.config import FaunaConfig, NeedsConfig
from lineage_sim.fauna.genome import Gene, Genes, Weights


class Sense(IntEnum):
    """Brain inputs. Directions are (x, y) pairs scaled by closeness, 0 when nothing is
    in range."""

    ENERGY = 0  # reserve as a share of capacity
    FOOD_HERE = 1  # plant biomass under the creature
    FOOD_X = 2  # where plant biomass increases
    FOOD_Y = 3
    PREY_X = 4  # nearest creature it could kill, sensed only when hungry
    PREY_Y = 5
    THREAT_X = 6  # nearest creature that could kill it
    THREAT_Y = 7
    MATE_X = 8  # nearest compatible adult, sensed only when ready to breed
    MATE_Y = 9
    LAND_X = 10  # where there is more land
    LAND_Y = 11
    IN_WATER = 12
    CROWD = 13  # share of the population cap within sense range
    NEIGHBOUR_X = 14  # nearest creature of its own kind
    NEIGHBOUR_Y = 15
    LOW_X = 16  # where grazeable low growth (lichen, grass) increases (M5)
    LOW_Y = 17
    WOODY_X = 18  # where grazeable woody growth (shrub, trees) increases (M5)
    WOODY_Y = 19
    CARRION_X = 20  # where there is more carrion (remains of the dead) to scavenge
    CARRION_Y = 21
    # Needs (ADR 0026), only in brains of a world with [needs] enabled:
    WATER = 22  # water reserve as a share of capacity
    WATER_X = 23  # way to the nearest fresh water in sense range, × thirst's urgency
    WATER_Y = 24
    # The ground (needs phase 9), only in brains of a world with [needs] terrain_cost on: the
    # way the slope and the forest density rise, as LAND_X/Y does for land.
    SLOPE_X = 25
    SLOPE_Y = 26
    FOREST_X = 27
    FOREST_Y = 28


SENSE_COUNT = 22  # the senses every brain has
NEEDS_SENSE_COUNT = 25  # with the needs on
TERRAIN_SENSE_COUNT = len(Sense)  # with the cost of the ground on too
HIDDEN = 8
OUTPUTS = 2  # steering x, y


def weight_count(senses: int) -> int:
    """Weights of a brain with ``senses`` inputs."""
    return senses * OUTPUTS + senses * HIDDEN + HIDDEN + HIDDEN * OUTPUTS + OUTPUTS


def senses_of(weights: NDArray[np.float32]) -> int:
    """How many inputs the brains in ``weights`` (one row each) take."""
    width = int(weights.shape[1])
    for senses in (SENSE_COUNT, NEEDS_SENSE_COUNT, TERRAIN_SENSE_COUNT):
        if weight_count(senses) == width:
            return senses
    raise ValueError(f"no brain has {width} weights")


WEIGHT_COUNT = weight_count(SENSE_COUNT)
NEEDS_WEIGHT_COUNT = weight_count(NEEDS_SENSE_COUNT)
TERRAIN_WEIGHT_COUNT = weight_count(TERRAIN_SENSE_COUNT)


def sense_count(needs: NeedsConfig | None) -> int:
    """How many senses the brains of a world have: 22, 25 with the needs on, 29 with the
    cost of the ground too."""
    if needs is None or not needs.enabled:
        return SENSE_COUNT
    return TERRAIN_SENSE_COUNT if needs.terrain_cost else NEEDS_SENSE_COUNT


# Directional senses whose gains are learned during life, by their x component (the y
# component is the next sense).
FOLLOWED = (Sense.FOOD_X, Sense.PREY_X, Sense.THREAT_X, Sense.MATE_X, Sense.LAND_X,
            Sense.NEIGHBOUR_X, Sense.LOW_X, Sense.WOODY_X, Sense.CARRION_X)  # fmt: skip
LEARNED_COUNT = len(FOLLOWED)
_FOLLOW_X = np.array(FOLLOWED, dtype=np.intp)
_FOLLOW_Y = _FOLLOW_X + 1


def direct_index(senses: int, output: int, sense: int) -> int:
    """Column of the direct weight from ``sense`` to steering ``output`` (0 x, 1 y) in a
    brain of ``senses`` inputs."""
    return output * senses + sense


Senses = NDArray[np.float32]  # shape (creatures, SENSE_COUNT)
Learned = NDArray[np.float32]  # shape (creatures, LEARNED_COUNT)


def steer(weights: Weights, senses: Senses) -> NDArray[np.float32]:
    """Steering vectors in [-1, 1]², shape (creatures, 2)."""
    return np.tanh(think(weights, senses)).astype(np.float32)


def think(weights: Weights, senses: Senses) -> NDArray[np.float32]:
    """The steering drive before squashing, shape (creatures, 2)."""
    n, s = weights.shape[0], int(senses.shape[1])
    if weights.shape[1] != weight_count(s):
        raise ValueError(f"{weights.shape[1]} weights do not fit {s} senses")
    cuts = np.cumsum([s * OUTPUTS, s * HIDDEN, HIDDEN, HIDDEN * OUTPUTS])
    direct = weights[:, : cuts[0]].reshape(n, OUTPUTS, s)
    hidden_w = weights[:, cuts[0] : cuts[1]].reshape(n, HIDDEN, s)
    hidden_b = weights[:, cuts[1] : cuts[2]]
    out_w = weights[:, cuts[2] : cuts[3]].reshape(n, OUTPUTS, HIDDEN)
    out_b = weights[:, cuts[3] :]
    hidden = np.tanh(np.einsum("nhs,ns->nh", hidden_w, senses) + hidden_b)
    drive = np.einsum("nos,ns->no", direct, senses) + np.einsum("noh,nh->no", out_w, hidden)
    return (drive + out_b).astype(np.float32)


def with_learned(weights: Weights, learned: Learned) -> Weights:
    """The weights a creature steers by: innate plus its learned gains."""
    s = senses_of(weights)
    effective = weights.copy()
    effective[:, _FOLLOW_X] += learned
    effective[:, s + _FOLLOW_Y] += learned
    return effective


def eligibility(senses: Senses, noise: NDArray[np.float32]) -> Learned:
    """Noise · sensed direction for every learned gain: the derivative, with respect to
    the gain, of how far the drive moved along this tick's noise."""
    return (noise[:, 0:1] * senses[:, _FOLLOW_X] + noise[:, 1:2] * senses[:, _FOLLOW_Y]).astype(
        np.float32
    )


def exploring(
    exploration: NDArray[np.float32], age_h: NDArray[np.float32], fade_hours: float, floor: float
) -> NDArray[np.float32]:
    """Exploration noise at each creature's age: its full ``exploration`` at birth, fading
    with time constant ``fade_hours`` to ``floor`` of it in adults (play is for the young)."""
    fade = np.exp(-age_h / np.float32(fade_hours))
    return (exploration * (floor + (1.0 - floor) * fade)).astype(np.float32)


def taste(
    learned: Learned,
    gain_index: NDArray[np.intp],
    bite: NDArray[np.float32],
    value: NDArray[np.float32],
    expected: NDArray[np.float32],
    rate: NDArray[np.float32],
    hours: float,
    limit: float,
    memory_hours: float,
) -> tuple[Learned, NDArray[np.float32]]:
    """Learning from meals (associative, like taste aversion): the learned gain on the
    sense of the food just eaten (``gain_index``, -1 for none) moves by rate × how much
    was bitten (share of a full bite) × how much better this food was than usual
    (``value`` minus ``expected``). ``expected`` is each creature's running average meal
    value over ``memory_hours``, NaN before its first meal. Returns both updated."""
    ate = bite > 0
    expected = np.where(ate & np.isnan(expected), value, expected).astype(np.float32)
    surprise = np.where(ate, value - expected, 0.0).astype(np.float32)
    rows = np.nonzero(ate & (gain_index >= 0))[0]
    learned = learned.copy()
    if rows.size:
        step = rate[rows] * bite[rows] * surprise[rows] * np.float32(hours)
        columns = gain_index[rows]
        learned[rows, columns] = np.clip(learned[rows, columns] + step, -limit, limit)
    follow = np.float32(1.0 - np.exp(-hours / memory_hours))
    expected = np.where(ate, expected + follow * bite * surprise, expected).astype(np.float32)
    return learned, expected


def learn(
    learned: Learned,
    trace: Learned,
    advantage: NDArray[np.float32],
    rate: NDArray[np.float32],
    hours: float,
    limit: float,
    forget_hours: float,
) -> Learned:
    """One learning step: each learned gain fades toward 0 with time constant
    ``forget_hours`` (so gains nothing rewards do not wander off), then moves along its
    trace by rate × advantage, within ±``limit``. ``advantage`` is reward minus
    baseline, one value per creature."""
    keep = np.float32(np.exp(-hours / forget_hours))
    step = (rate * advantage * np.float32(hours))[:, None] * trace
    return np.clip(keep * learned + step, -limit, limit).astype(np.float32)


def founder_weights(
    rng: Generator, cfg: FaunaConfig, genes: Genes, needs: NeedsConfig | None = None
) -> Weights:
    """Brains of creatures arriving from elsewhere: instincts that fit their body, plus
    small random weights everywhere else. With ``needs`` on, the brain has the water senses
    and the instinct to go to water when thirsty."""
    n = genes.shape[0]
    s = sense_count(needs)
    weights = rng.normal(0.0, cfg.founder_brain_sigma, (n, weight_count(s))).astype(np.float32)
    direct = weights[:, : s * OUTPUTS].reshape(n, OUTPUTS, s).copy()
    diet, aquatic = genes[:, Gene.DIET], genes[:, Gene.AQUATIC]
    instincts = (
        (Sense.FOOD_X, Sense.FOOD_Y, cfg.instinct_food * (1.0 - diet)),
        (Sense.PREY_X, Sense.PREY_Y, cfg.instinct_prey * diet),
        (Sense.CARRION_X, Sense.CARRION_Y, cfg.instinct_scavenge * diet),
        (Sense.THREAT_X, Sense.THREAT_Y, np.full(n, -cfg.instinct_flee)),
        (Sense.MATE_X, Sense.MATE_Y, np.full(n, cfg.instinct_mate)),
        # Land animals head for land, swimmers for water.
        (Sense.LAND_X, Sense.LAND_Y, cfg.instinct_land * (1.0 - 2.0 * aquatic)),
        # Keep some distance from the nearest of its kind, so a group spreads over its food.
        (Sense.NEIGHBOUR_X, Sense.NEIGHBOUR_Y, np.full(n, -cfg.instinct_space)),
    )
    if needs is not None and s >= NEEDS_SENSE_COUNT:
        # Go to water when thirsty (the sense is 0 when it is not).
        instincts += ((Sense.WATER_X, Sense.WATER_Y, np.full(n, needs.instinct_water)),)
    if needs is not None and s == TERRAIN_SENSE_COUNT:
        # Keep off the ground that costs this body the most: a founder avoids a slope in
        # proportion to how badly its body climbs, and a forest as it is bulky. The weights
        # then drift as evolution finds where each body is better off.
        from lineage_sim.fauna.creature import terrain_hardness

        climb, bulk = terrain_hardness(needs, genes)
        instincts += (
            (Sense.SLOPE_X, Sense.SLOPE_Y, -needs.instinct_terrain * climb),
            (Sense.FOREST_X, Sense.FOREST_Y, -needs.instinct_terrain * bulk),
        )
    for sense_x, sense_y, strength in instincts:
        direct[:, 0, sense_x] += strength
        direct[:, 1, sense_y] += strength
    weights[:, : s * OUTPUTS] = direct.reshape(n, s * OUTPUTS)
    return weights


def _blocks(weights: Weights, s: int) -> tuple[Weights, Weights, Weights]:
    """The weights cut into direct (n, OUTPUTS, s), hidden (n, HIDDEN, s) and the rest."""
    n = weights.shape[0]
    direct = weights[:, : s * OUTPUTS].reshape(n, OUTPUTS, s)
    hidden = weights[:, s * OUTPUTS : s * (OUTPUTS + HIDDEN)].reshape(n, HIDDEN, s)
    return direct, hidden, weights[:, s * (OUTPUTS + HIDDEN) :]


def fit_senses(weights: Weights, target: int) -> Weights:
    """Brains of any width made ``target`` senses wide: the senses they have keep their
    weights, new ones start at zero (they steer exactly as before until the new sense is
    felt), and senses cut off are dropped."""
    have = senses_of(weights)
    if have == target:
        return weights
    n = weights.shape[0]
    direct, hidden, rest = _blocks(weights, have)
    keep = min(have, target)
    new_direct = np.zeros((n, OUTPUTS, target), dtype=np.float32)
    new_hidden = np.zeros((n, HIDDEN, target), dtype=np.float32)
    new_direct[:, :, :keep] = direct[:, :, :keep]
    new_hidden[:, :, :keep] = hidden[:, :, :keep]
    parts = (new_direct.reshape(n, -1), new_hidden.reshape(n, -1), rest)
    return np.concatenate(parts, axis=1).astype(np.float32)


def widen(weights: Weights) -> Weights:
    """Brains of 22 senses given the needs' senses with zero weights: they steer exactly
    as before until thirst is felt, and then only as far as evolution teaches them. Brains
    that already have them (or the ground's too) are left as they are."""
    if senses_of(weights) >= NEEDS_SENSE_COUNT:
        return weights
    return fit_senses(weights, NEEDS_SENSE_COUNT)


def narrow(weights: Weights) -> Weights:
    """Brains with the needs' senses without them (a world loaded with the needs off)."""
    return fit_senses(weights, SENSE_COUNT)
