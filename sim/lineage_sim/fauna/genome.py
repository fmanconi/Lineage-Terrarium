"""Creature genome: genes in [0, 1] (body and learning), brain weights, rare-gene slots.

Genomes are rows of arrays, one row per creature, so every function here works on a
whole population at once.
"""

from __future__ import annotations

from enum import IntEnum

import numpy as np
from numpy.random import Generator
from numpy.typing import NDArray

from lineage_sim.config import FaunaConfig

Genes = NDArray[np.float32]  # shape (creatures, GENE_COUNT)
Weights = NDArray[np.float32]  # shape (creatures, brain parameters)
Slots = NDArray[np.uint16]  # shape (creatures,): one bit per rare-gene slot


class Gene(IntEnum):
    """The genes. Each is in [0, 1]; the phenotype gives each a benefit and a cost."""

    SIZE = 0  # body mass
    DIET = 1  # 0 eats plants … 1 eats meat
    LIMBS = 2  # number of leg pairs
    SPEED = 3  # muscle: top speed
    ARMOUR = 4  # plates: protection, weight
    SENSE = 5  # eyes and ears: perception range
    AQUATIC = 6  # 0 land animal … 1 swimmer
    JAW = 7  # bite: grazing rate and attack power
    BROOD = 8  # 0 one large young … 1 many small ones
    HUE = 9  # body colour (and mate recognition)
    PATTERN = 10  # body pattern (and mate recognition)
    LEARNING = 11  # how fast the brain learns during life
    EXPLORATION = 12  # how much it tries out while steering, so it has something to learn from
    SOCIAL = 13  # how much of its mother's learned plant preferences a newborn takes on


GENE_COUNT = len(Gene)


class NeedsGene(IntEnum):
    """The needs' genes (ADR 0026, needs §4), after the body genes: a genome has them only
    in a world with ``[needs] enabled``. Each is in [0, 1] and acts on the body only as its
    distance from NEEDS_GENE_NEUTRAL, so at that value a creature is the one it would be
    without them."""

    WATER_ECONOMY = 14  # 0 drinks a lot … 1 frugal; frugal is slower and breeds slower
    RESERVE = 15  # a larger store of water and fat; heavier: slower, a higher basal burn
    RANGE = 16  # home range and memory of places (needs §6, step 5); brain upkeep
    GREGARIOUS = 17  # how strongly it seeks its own kind (needs §7, step 5); its upkeep


NEEDS_GENE_COUNT = GENE_COUNT + len(NeedsGene)
# The value at which a needs gene changes nothing: the founders' centre, and what a save
# written without the genes reads them as.
NEEDS_GENE_NEUTRAL = 0.5
# Genes that count in the genetic distance (mating and species): the body genes and, with
# the needs, the two that mark a water strategy. RANGE and GREGARIOUS do not count until
# they act (step 5). They are the genome's first columns, so a slice takes them.
DISTANCE_GENE_COUNT = GENE_COUNT + 2
assert NeedsGene.RESERVE < DISTANCE_GENE_COUNT <= NeedsGene.RANGE


def gene_count(needs_on: bool) -> int:
    """Width of a genome: GENE_COUNT, or NEEDS_GENE_COUNT with the needs on."""
    return NEEDS_GENE_COUNT if needs_on else GENE_COUNT


def fit_width(genes: Genes, width: int) -> Genes:
    """``genes`` with ``width`` columns: the needs' genes added at their neutral value, or
    dropped. A genome already that wide is returned as it is."""
    if genes.shape[1] == width:
        return genes
    if genes.shape[1] > width:
        return np.ascontiguousarray(genes[:, :width]).astype(np.float32)
    extra = np.full((genes.shape[0], width - genes.shape[1]), NEEDS_GENE_NEUTRAL, np.float32)
    return np.concatenate([genes, extra], axis=1).astype(np.float32)


def random_genes(rng: Generator, count: int) -> Genes:
    return rng.random((count, GENE_COUNT)).astype(np.float32)


def _counted(genes: Genes) -> Genes:
    return genes[..., :DISTANCE_GENE_COUNT]


def distance(a: Genes, b: Genes) -> NDArray[np.float32]:
    """Mean absolute difference per gene between matching rows of ``a`` and ``b``, over
    the genes that count (DISTANCE_GENE_COUNT: with the needs, not RANGE nor GREGARIOUS)."""
    return np.abs(_counted(a) - _counted(b)).mean(axis=-1).astype(np.float32)


def distance_matrix(genes: Genes) -> NDArray[np.float32]:
    """Genetic distance between every pair of creatures, shape (n, n)."""
    counted = _counted(genes)
    return np.abs(counted[:, None, :] - counted[None, :, :]).mean(axis=-1).astype(np.float32)


def crossover(
    rng: Generator, a: NDArray[np.float32], b: NDArray[np.float32]
) -> NDArray[np.float32]:
    """Each value of a child row comes from parent ``a`` or parent ``b`` with equal odds."""
    return np.where(rng.random(a.shape) < 0.5, a, b).astype(np.float32)


def mutate_genes(rng: Generator, genes: Genes, sigma: float) -> Genes:
    return np.clip(genes + rng.normal(0.0, sigma, genes.shape), 0.0, 1.0).astype(np.float32)


def mutate_weights(rng: Generator, weights: Weights, sigma: float) -> Weights:
    return (weights + rng.normal(0.0, sigma, weights.shape)).astype(np.float32)


def inherit_slots(rng: Generator, cfg: FaunaConfig, a: Slots, b: Slots) -> Slots:
    """Rare-gene slots of children: each bit from one parent, then rare gains and losses."""
    bits = np.arange(cfg.rare_slots, dtype=np.uint16)
    from_a = rng.random((a.size, cfg.rare_slots)) < 0.5
    carried = np.where(from_a, (a[:, None] >> bits) & 1, (b[:, None] >> bits) & 1).astype(bool)
    chance = np.where(carried, cfg.rare_loss_probability, cfg.rare_gain_probability)
    carried ^= rng.random(carried.shape) < chance
    return (carried.astype(np.uint16) << bits).sum(axis=1).astype(np.uint16)
