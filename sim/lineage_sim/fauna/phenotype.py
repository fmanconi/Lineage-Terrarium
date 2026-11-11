"""Genome → body. The single definition of what the genes mean physically.

The renderer draws bodies from the same derived values (R2 ports these formulas and is
checked against `sim/tests/fixtures/phenotypes.json`). Every benefit has a cost:
anything that makes a creature bigger, faster, tougher or sharper raises its energy burn.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from lineage_sim.config import FaunaConfig, NeedsConfig
from lineage_sim.fauna.genome import (
    NEEDS_GENE_COUNT,
    NEEDS_GENE_NEUTRAL,
    Gene,
    Genes,
    NeedsGene,
    fit_width,
)

Values = NDArray[np.float32]  # one value per creature

# The `[fauna]` keys `phenotype` reads. With a genome they are all the renderer's port
# needs, so they travel with its specimens and its world (R2).
CONFIG_KEYS = (
    "mass_min",
    "mass_max",
    "metabolic_exponent",
    "limb_pairs_max",
    "speed_base",
    "speed_floor",
    "limbless_speed",
    "extra_limb_drag",
    "armour_slowdown",
    "armour_limb_relief",
    "aquatic_land_slowdown",
    "speed_mass_exponent",
    "swim_speed",
    "swim_floor",
    "swim_limb_drag",
    "cost_speed",
    "cost_sense",
    "cost_armour",
    "cost_jaw",
    "cost_limb_pair",
    "cost_aquatic",
    "cost_learning",
    "lifespan_base",
    "lifespan_mass_exponent",
    "sense_base",
    "sense_gain",
    "basal_rate",
    "move_cost",
    "capacity_per_mass",
    "graze_rate",
    "graze_jaw_floor",
    "diet_exponent",
    "meat_diet_exponent",
    "attack_jaw_floor",
    "armour_strength",
    "maturity_share",
    "brood_max",
    "learning",
    "learning_rate_max",
    "exploration_max",
    "social_copy_max",
)

# The `[needs]` keys `phenotype` reads with the needs on (ADR 0026, step 4); they travel
# with the fauna config when the needs are on.
NEEDS_CONFIG_KEYS = (
    "water_per_mass",
    "economy_saving",
    "economy_slowdown",
    "economy_breed_delay",
    "reserve_gain",
    "reserve_slowdown",
    "reserve_burn",
    "cost_range",
    "cost_gregarious",
)


@dataclass(frozen=True)
class Phenotype:
    """Derived body values, one entry per creature."""

    mass: Values
    limb_pairs: Values  # whole numbers, 0 … limb_pairs_max
    land_speed: Values  # cells per hour
    swim_speed: Values  # cells per hour
    sense_range: Values  # cells
    basal_burn: Values  # energy per hour at rest
    move_cost: Values  # energy per cell travelled
    capacity: Values  # largest energy reserve
    graze_rate: Values  # plant biomass (full cells) per hour
    plant_efficiency: Values  # share of plant energy absorbed
    meat_efficiency: Values  # share of meat energy absorbed
    attack: Values  # attack power
    defence: Values
    lifespan_h: Values  # hours
    maturity_h: Values  # age at which it can breed, hours
    brood: Values  # young per brood, whole numbers
    learning_rate: Values  # brain weight change per unit trace per unit reward, per hour
    exploration: Values  # standard deviation of the noise on each steering drive
    social: Values  # share of its mother's learned plant preferences a newborn takes on
    # The needs (ADR 0026): 0, 1 and 1 while they are off.
    water_capacity: Values  # largest water reserve (water units)
    water_drain: Values  # factor on the water it burns (WATER_ECONOMY)
    breed_delay: Values  # factor on the rest between broods (WATER_ECONOMY)


def _needs_terms(
    needs: NeedsConfig | None, g: NDArray[np.float32]
) -> tuple[NDArray[np.float32], ...] | None:
    """With the needs on and their genes in the genome: the factors on speed, upkeep and
    reserves, the water drain, the breeding delay and the reserve factor, each 1 when every
    needs gene is at NEEDS_GENE_NEUTRAL (as in a genome short of them). None with the needs
    off."""
    if needs is None or not needs.enabled:
        return None
    g = fit_width(g, NEEDS_GENE_COUNT)
    f32 = np.float32

    def deviation(gene: NeedsGene) -> NDArray[np.float32]:
        return (f32(2.0) * (g[:, gene] - f32(NEEDS_GENE_NEUTRAL))).astype(np.float32)

    economy, reserve = deviation(NeedsGene.WATER_ECONOMY), deviation(NeedsGene.RESERVE)
    ranging, gregarious = deviation(NeedsGene.RANGE), deviation(NeedsGene.GREGARIOUS)
    slower = (f32(1.0) - f32(needs.economy_slowdown) * economy) * (
        f32(1.0) - f32(needs.reserve_slowdown) * reserve
    )
    # Added to the upkeep sum, as the body genes' costs are: a larger brain for places
    # (RANGE) and for its own kind (GREGARIOUS).
    upkeep = f32(needs.cost_range) * ranging + f32(needs.cost_gregarious) * gregarious
    burn = f32(1.0) + f32(needs.reserve_burn) * reserve
    drain = f32(1.0) - f32(needs.economy_saving) * economy
    delay = f32(1.0) + f32(needs.economy_breed_delay) * economy
    store = f32(1.0) + f32(needs.reserve_gain) * reserve
    return slower, upkeep, burn, drain, delay, store


def phenotype(cfg: FaunaConfig, genes: Genes, needs: NeedsConfig | None = None) -> Phenotype:
    """The body of each genome. With ``needs`` on and a genome of NEEDS_GENE_COUNT genes,
    the needs' genes act too (needs §4); otherwise they are ignored."""
    g = genes.astype(np.float32)
    terms = _needs_terms(needs, g)
    size, diet, speed = g[:, Gene.SIZE], g[:, Gene.DIET], g[:, Gene.SPEED]
    armour, aquatic, jaw = g[:, Gene.ARMOUR], g[:, Gene.AQUATIC], g[:, Gene.JAW]
    # Without lifetime learning (the M4 brain) the learning genes do nothing and cost nothing.
    learns = 1.0 if cfg.learning else 0.0
    learning = learns * g[:, Gene.LEARNING]

    mass = cfg.mass_min * (cfg.mass_max / cfg.mass_min) ** size
    scaled = mass**cfg.metabolic_exponent
    limb_pairs = np.rint(g[:, Gene.LIMBS] * cfg.limb_pairs_max)

    muscle = cfg.speed_floor + (1.0 - cfg.speed_floor) * speed
    legs = cfg.limbless_speed + (1.0 - cfg.limbless_speed) * np.minimum(limb_pairs, 2.0) / 2.0
    legs = legs - cfg.extra_limb_drag * np.maximum(limb_pairs - 2.0, 0.0)
    plates = 1.0 - cfg.armour_slowdown * armour * np.maximum(
        1.0 - cfg.armour_limb_relief * limb_pairs, 0.0
    )
    land_speed = (
        cfg.speed_base
        * muscle
        * legs
        * plates
        * (1.0 - cfg.aquatic_land_slowdown * aquatic)
        * mass**cfg.speed_mass_exponent
    )
    swim_speed = (
        cfg.swim_speed
        * (cfg.swim_floor + (1.0 - cfg.swim_floor) * aquatic)
        * (1.0 - cfg.swim_limb_drag * limb_pairs / cfg.limb_pairs_max)
        * muscle
        * mass**cfg.speed_mass_exponent
    )

    upkeep = (
        1.0
        + cfg.cost_speed * speed
        + cfg.cost_sense * g[:, Gene.SENSE]
        + cfg.cost_armour * armour
        + cfg.cost_jaw * jaw
        + cfg.cost_limb_pair * limb_pairs
        + cfg.cost_aquatic * aquatic
        + cfg.cost_learning * learning
    )
    lifespan_h = 24.0 * cfg.lifespan_base * mass**cfg.lifespan_mass_exponent
    basal_burn = cfg.basal_rate * scaled * upkeep
    capacity = cfg.capacity_per_mass * mass
    n = g.shape[0]
    water_capacity = np.zeros(n, dtype=np.float32)
    water_drain = np.ones(n, dtype=np.float32)
    breed_delay = np.ones(n, dtype=np.float32)
    if terms is not None and needs is not None:
        slower, extra_upkeep, burn, water_drain, breed_delay, store = terms
        land_speed = land_speed * slower
        swim_speed = swim_speed * slower
        basal_burn = cfg.basal_rate * scaled * (upkeep + extra_upkeep) * burn
        capacity = capacity * store
        water_capacity = needs.water_per_mass * mass * store

    def out(values: NDArray[np.floating]) -> Values:
        return values.astype(np.float32)

    return Phenotype(
        mass=out(mass),
        limb_pairs=out(limb_pairs),
        land_speed=out(land_speed),
        swim_speed=out(swim_speed),
        sense_range=out(cfg.sense_base + cfg.sense_gain * g[:, Gene.SENSE]),
        basal_burn=out(basal_burn),
        move_cost=out(cfg.move_cost * scaled),
        capacity=out(capacity),
        graze_rate=out(
            cfg.graze_rate * scaled * (cfg.graze_jaw_floor + (1.0 - cfg.graze_jaw_floor) * jaw)
        ),
        plant_efficiency=out((1.0 - diet) ** cfg.diet_exponent),
        meat_efficiency=out(diet**cfg.meat_diet_exponent),
        attack=out(mass * (cfg.attack_jaw_floor + jaw)),
        defence=out(mass * (1.0 + cfg.armour_strength * armour)),
        lifespan_h=out(lifespan_h),
        maturity_h=out(cfg.maturity_share * lifespan_h),
        brood=out(1.0 + np.rint(g[:, Gene.BROOD] * (cfg.brood_max - 1))),
        learning_rate=out(cfg.learning_rate_max * learning),
        exploration=out(cfg.exploration_max * learns * g[:, Gene.EXPLORATION]),
        social=out(cfg.social_copy_max * learns * g[:, Gene.SOCIAL]),
        water_capacity=out(water_capacity),
        water_drain=out(water_drain),
        breed_delay=out(breed_delay),
    )


def phenotype_config(cfg: FaunaConfig) -> dict[str, float | bool]:
    """The values of `CONFIG_KEYS`, as the renderer's port of `phenotype` reads them."""
    return {key: getattr(cfg, key) for key in CONFIG_KEYS}


def needs_phenotype_config(needs: NeedsConfig) -> dict[str, float]:
    """The values of `NEEDS_CONFIG_KEYS`, as the renderer's port reads them (needs on)."""
    return {key: float(getattr(needs, key)) for key in NEEDS_CONFIG_KEYS}
