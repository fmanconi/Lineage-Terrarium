"""The needs' genes (ADR 0026, step 4): WATER_ECONOMY, RESERVE, RANGE, GREGARIOUS. Their
phenotype, a cost measurable for each in a controlled scenario, mutation, founders, the
genetic distance, and saves that read them as neutral."""

from __future__ import annotations

import json
from dataclasses import fields, replace
from pathlib import Path

import numpy as np
import pytest
from fauna_site import GRAZER, HUNTER, Site
from lineage_sim.config import Config, ConfigError, NeedsConfig, parse_config
from lineage_sim.fauna import genome as gn
from lineage_sim.fauna.genome import (
    GENE_COUNT,
    NEEDS_GENE_COUNT,
    NEEDS_GENE_NEUTRAL,
    NeedsGene,
)
from lineage_sim.fauna.phenotype import (
    NEEDS_CONFIG_KEYS,
    Phenotype,
    needs_phenotype_config,
    phenotype,
)
from lineage_sim.species import daughter_name
from lineage_sim.state import io
from lineage_sim.world import World

FIXTURES = Path(__file__).parent / "fixtures"
DAY_S = 86_400
# The fields the needs off has too: every field but the needs' own.
_NEEDS_FIELDS = {"water_capacity", "water_drain", "breed_delay"}
BASE_FIELDS = [f.name for f in fields(Phenotype) if f.name not in _NEEDS_FIELDS]


@pytest.fixture
def needs(config: Config) -> NeedsConfig:
    return replace(config.needs, enabled=True)


def _on(config: Config) -> Config:
    return replace(config, needs=replace(config.needs, enabled=True))


def _genome(base: tuple[float, ...] = GRAZER, /, **values: float) -> tuple[float, ...]:
    """``base`` with the four needs' genes: neutral, but for those named."""
    extra = [NEEDS_GENE_NEUTRAL] * len(NeedsGene)
    for name, value in values.items():
        extra[NeedsGene[name] - GENE_COUNT] = value
    return (*base, *extra)


def _body(config: Config, needs: NeedsConfig | None, *rows: tuple[float, ...]) -> Phenotype:
    return phenotype(config.fauna, np.array(rows, dtype=np.float32), needs)


def _row(site: Site, ident: int) -> int:
    return int(np.flatnonzero(site.fauna.ids == ident)[0])


# -- the genome --


def test_the_genome_is_wider_only_with_the_needs_on(config: Config, needs: NeedsConfig) -> None:
    assert [int(g) for g in NeedsGene] == list(range(GENE_COUNT, NEEDS_GENE_COUNT))
    assert (gn.gene_count(False), gn.gene_count(True)) == (14, 18)
    assert Site(config).fauna.gene_count == GENE_COUNT
    assert Site(config, needs=needs).fauna.gene_count == NEEDS_GENE_COUNT
    narrow = np.array([GRAZER], dtype=np.float32)
    wide = gn.fit_width(narrow, NEEDS_GENE_COUNT)
    assert wide.shape == (1, NEEDS_GENE_COUNT)
    assert (wide[0, GENE_COUNT:] == NEEDS_GENE_NEUTRAL).all()
    assert (gn.fit_width(wide, GENE_COUNT) == narrow).all()
    assert gn.fit_width(narrow, GENE_COUNT) is narrow


def test_only_the_water_strategy_counts_in_the_distance() -> None:
    base = np.array([_genome()], dtype=np.float32)
    for gene, counts in ((NeedsGene.WATER_ECONOMY, True), (NeedsGene.RESERVE, True),
                         (NeedsGene.RANGE, False), (NeedsGene.GREGARIOUS, False)):  # fmt: skip
        other = base.copy()
        other[0, gene] = 1.0
        apart = float(gn.distance(base, other)[0])
        assert (apart > 0.0) is counts, gene.name
        assert float(gn.distance_matrix(np.concatenate([base, other]))[0, 1]) == apart
    # A 14-gene genome is measured over its 14 genes, as before the needs.
    a, b = base[:, :GENE_COUNT], base[:, :GENE_COUNT].copy()
    b[0, 0] += 0.28
    assert float(gn.distance(a, b)[0]) == pytest.approx(0.28 / GENE_COUNT, abs=1e-6)
    # Over 16 genes with the needs: a body gene's difference weighs 14/16 of what it did.
    wide_b = base.copy()
    wide_b[0, 0] += 0.28
    assert float(gn.distance(base, wide_b)[0]) == pytest.approx(0.28 / 16, abs=1e-6)


def test_children_keep_every_gene_within_its_bounds() -> None:
    rng = np.random.default_rng(5)
    a = np.zeros((300, NEEDS_GENE_COUNT), dtype=np.float32)
    b = np.ones((300, NEEDS_GENE_COUNT), dtype=np.float32)
    child = gn.mutate_genes(rng, gn.crossover(rng, a, b), 0.2)
    assert child.shape == (300, NEEDS_GENE_COUNT)
    assert float(child.min()) >= 0.0
    assert float(child.max()) <= 1.0
    for gene in NeedsGene:  # each needs gene comes from either parent, then mutates
        assert 0.3 < float(child[:, gene].mean()) < 0.7


def test_species_names_come_from_the_body_genes_only() -> None:
    parent = np.array(_genome(), dtype=np.float32)
    daughter = parent.copy()
    daughter[3] += 0.2  # SPEED
    for gene in NeedsGene:
        daughter[gene] = 1.0  # diverged far more on every needs gene
    name = daughter_name(["ba", "de"], daughter, parent, set())
    assert name == daughter_name(["ba", "de"], daughter[:GENE_COUNT], parent[:GENE_COUNT], set())


# -- the phenotype --


def test_at_the_neutral_value_the_body_is_the_one_without_the_genes(
    config: Config, needs: NeedsConfig
) -> None:
    rows = [GRAZER, HUNTER, tuple([0.0] * GENE_COUNT), tuple([1.0] * GENE_COUNT)]
    off = _body(config, None, *rows)
    on = _body(config, needs, *[_genome(row) for row in rows])
    for name in BASE_FIELDS:
        np.testing.assert_array_equal(getattr(on, name), getattr(off, name), err_msg=name)
    np.testing.assert_allclose(on.water_capacity, needs.water_per_mass * off.mass, rtol=1e-6)
    assert (on.water_drain == 1.0).all()
    assert (on.breed_delay == 1.0).all()
    # A genome short of the genes, with the needs on, reads them as neutral.
    short = _body(config, needs, *rows)
    np.testing.assert_array_equal(short.water_capacity, on.water_capacity)
    # With the needs off the genes do nothing, and nothing of the needs is derived.
    ignored = _body(config, None, *[_genome(row, WATER_ECONOMY=1.0, RESERVE=0.0) for row in rows])
    for name in BASE_FIELDS:
        np.testing.assert_array_equal(getattr(ignored, name), getattr(off, name), err_msg=name)
    assert (off.water_capacity == 0.0).all()
    assert (off.water_drain == 1.0).all()


def test_what_each_needs_gene_buys_and_costs(config: Config, needs: NeedsConfig) -> None:
    low, mid, high = 0.0, 0.5, 1.0

    def body(**values: float) -> Phenotype:
        return _body(config, needs, _genome(**values))

    neutral = body()
    frugal, thirsty = body(WATER_ECONOMY=high), body(WATER_ECONOMY=low)
    assert frugal.water_drain[0] < neutral.water_drain[0] < thirsty.water_drain[0]
    assert frugal.land_speed[0] < neutral.land_speed[0] < thirsty.land_speed[0]
    assert frugal.swim_speed[0] < thirsty.swim_speed[0]
    assert frugal.breed_delay[0] > neutral.breed_delay[0] > thirsty.breed_delay[0]
    assert frugal.water_drain[0] == pytest.approx(1.0 - needs.economy_saving)

    camel, lean = body(RESERVE=high), body(RESERVE=low)
    assert camel.water_capacity[0] > neutral.water_capacity[0] > lean.water_capacity[0]
    assert camel.capacity[0] > neutral.capacity[0] > lean.capacity[0]
    assert camel.land_speed[0] < neutral.land_speed[0] < lean.land_speed[0]
    assert camel.basal_burn[0] > neutral.basal_burn[0] > lean.basal_burn[0]
    assert camel.water_capacity[0] == pytest.approx(
        (1.0 + needs.reserve_gain) * neutral.water_capacity[0], rel=1e-6
    )

    for gene in ("RANGE", "GREGARIOUS"):
        more, less = body(**{gene: high}), body(**{gene: low})
        assert more.basal_burn[0] > neutral.basal_burn[0] > less.basal_burn[0], gene
        for name in BASE_FIELDS:  # nothing else changes, yet (step 5)
            if name != "basal_burn":
                assert getattr(more, name)[0] == getattr(neutral, name)[0], (gene, name)
    assert mid == NEEDS_GENE_NEUTRAL


class _Reads:
    """A config that notes every key read from it."""

    def __init__(self, cfg: object) -> None:
        self.cfg = cfg
        self.read: set[str] = set()

    def __getattr__(self, key: str) -> object:
        self.read.add(key)
        return getattr(self.cfg, key)


def test_the_phenotype_reads_only_the_needs_keys_it_ships(
    config: Config, needs: NeedsConfig
) -> None:
    reads = _Reads(needs)
    phenotype(config.fauna, np.array([_genome()], np.float32), reads)  # pyright: ignore[reportArgumentType]
    assert reads.read == {*NEEDS_CONFIG_KEYS, "enabled"}


def test_the_needs_specimens_for_the_renderer(config: Config, needs: NeedsConfig) -> None:
    """The frozen needs-on specimens the renderer's port is checked against."""
    reference = json.loads((FIXTURES / "phenotypes.json").read_text(encoding="utf-8"))
    block = reference["needs"]
    assert block["genes"] == [gene.name for gene in NeedsGene]
    assert block["config"] == needs_phenotype_config(needs)
    assert len(block["specimens"]) >= 10
    for specimen in block["specimens"]:
        assert len(specimen["genome"]) == NEEDS_GENE_COUNT
        body = _body(config, needs, tuple(specimen["genome"]))
        assert set(specimen["phenotype"]) == {f.name for f in fields(Phenotype)}
        for name, expected in specimen["phenotype"].items():
            assert float(getattr(body, name)[0]) == pytest.approx(expected, rel=1e-5), (
                specimen["name"],
                name,
            )


@pytest.mark.parametrize(
    "bad", ["economy_saving = 1.0", "reserve_gain = -0.1", "cost_range = -0.01"]
)
def test_bad_gene_values_are_refused(default_config_text: str, bad: str) -> None:
    key = bad.split("=")[0].strip()
    text = default_config_text.replace("[needs]\n", f"[needs]\n{bad}\n", 1)
    text = "\n".join(
        line for line in text.split("\n") if not (line.startswith(key + " ") and line != bad)
    )
    with pytest.raises(ConfigError, match=key):
        parse_config(text)


# -- a cost measurable for each gene, in a controlled scenario --


def test_a_frugal_creature_loses_less_water(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs, biomass=0.0)  # no water anywhere, none in food
    frugal = site.add(_genome(WATER_ECONOMY=1.0), [(20.0, 10.0)], energy_share=0.95)
    thirsty = site.add(_genome(WATER_ECONOMY=0.0), [(20.0, 30.0)], energy_share=0.95)
    fauna = site.fauna
    site.run(4.0)
    share = fauna.water / fauna.water_capacity
    lost_frugal = 1.0 - share[_row(site, int(frugal[0]))]
    lost_thirsty = 1.0 - share[_row(site, int(thirsty[0]))]
    assert lost_frugal > 0.0
    assert lost_thirsty > 2.0 * lost_frugal


def test_a_frugal_creature_is_slower_and_waits_longer_between_broods(
    config: Config, needs: NeedsConfig
) -> None:
    site = Site(config, needs=needs, biomass=0.0)
    # Adults past exactly the neutral wait between broods: only the thirsty is ready.
    idle = config.fauna.repro_cooldown_days
    frugal = site.add(_genome(WATER_ECONOMY=1.0), [(20.0, 10.0)], idle_days=idle)
    thirsty = site.add(_genome(WATER_ECONOMY=0.0), [(20.0, 30.0)], idle_days=idle)
    neutral = site.add(_genome(), [(40.0, 20.0)], idle_days=idle)
    fauna = site.fauna
    ready = fauna.ready
    assert not ready[_row(site, int(frugal[0]))]
    assert ready[_row(site, int(thirsty[0]))]
    assert ready[_row(site, int(neutral[0]))]
    speed = fauna.body.land_speed
    assert speed[_row(site, int(frugal[0]))] < speed[_row(site, int(thirsty[0]))]


def test_a_larger_reserve_outlasts_thirst_and_burns_more(
    config: Config, needs: NeedsConfig
) -> None:
    site = Site(config, needs=needs, biomass=0.0)
    camel = site.add(_genome(RESERVE=1.0), [(20.0, 10.0)], energy_share=0.95, water_share=0.2)
    lean = site.add(_genome(RESERVE=0.0), [(20.0, 30.0)], energy_share=0.95, water_share=0.2)
    fauna = site.fauna
    burn = fauna.body.basal_burn
    assert burn[_row(site, int(camel[0]))] > burn[_row(site, int(lean[0]))]
    for _ in range(48):
        site.run(1.0)
        if site.alive(lean) == 0:
            break
    assert site.alive(lean) == 0
    assert site.alive(camel) == 1
    assert fauna.tally.thirst == 1


@pytest.mark.parametrize("gene", ["RANGE", "GREGARIOUS"])
def test_range_and_gregariousness_cost_energy_at_rest(
    config: Config, needs: NeedsConfig, gene: str
) -> None:
    site = Site(config, needs=needs, biomass=0.0)  # nothing to graze: what is burnt shows
    more = site.add(_genome(**{gene: 1.0}), [(20.0, 10.0)], energy_share=0.95)
    less = site.add(_genome(**{gene: 0.0}), [(20.0, 30.0)], energy_share=0.95)
    fauna = site.fauna
    before = fauna.energy.copy()
    site.run(2.0)
    assert fauna.resting.all()  # both satiated: they stand, and only their upkeep burns
    burnt = before - fauna.energy
    assert burnt[_row(site, int(more[0]))] > burnt[_row(site, int(less[0]))] > 0.0


# -- breeding and founders --


def test_children_inherit_the_needs_genes_within_bounds(config: Config, needs: NeedsConfig) -> None:
    site = Site(config, needs=needs, pond=(slice(17, 23), slice(10, 16)))
    site.add(_genome(WATER_ECONOMY=1.0, RESERVE=0.0, RANGE=1.0, GREGARIOUS=0.0),
             [(12.0, 19.0)], energy_share=0.95, idle_days=10.0)  # fmt: skip
    site.add(_genome(WATER_ECONOMY=0.0, RESERVE=1.0, RANGE=0.0, GREGARIOUS=1.0),
             [(12.5, 19.0)], energy_share=0.95, idle_days=10.0)  # fmt: skip
    site.run(2.0)
    fauna = site.fauna
    assert fauna.tally.births > 0
    young = fauna.genes[fauna.age_hours < 2.0]
    assert young.shape[1] == NEEDS_GENE_COUNT
    assert float(young.min()) >= 0.0
    assert float(young.max()) <= 1.0
    # Each needs gene of a child is near one parent's end, not the neutral middle.
    ends = np.minimum(young[:, GENE_COUNT:], 1.0 - young[:, GENE_COUNT:])
    assert float(ends.max()) < 0.2


def test_founders_land_with_the_needs_genes_near_the_centre(
    config: Config, needs: NeedsConfig
) -> None:
    site = Site(config, needs=needs, pond=(slice(17, 23), slice(10, 16)))
    for k in range(6):
        site.fauna.arrive(site.rng, k, 8)
    fauna = site.fauna
    assert fauna.count > 0
    genes = fauna.genes[:, GENE_COUNT:]
    assert genes.shape[1] == len(NeedsGene)
    spread = needs.founder_gene_spread + config.fauna.founder_spread
    assert float(np.abs(genes - NEEDS_GENE_NEUTRAL).max()) < 5.0 * spread
    assert float(genes.std()) > 0.0  # a little apart
    assert fauna.get_state()["ancestors"].shape[1] == NEEDS_GENE_COUNT


# -- saves: N0 and old saves read as neutral --


def test_off_the_genome_and_its_save_are_as_before(config: Config) -> None:
    state = io.loads((FIXTURES / "saves" / "v13.lzma").read_bytes())
    world = World.restore(config, state)
    world.step(DAY_S)
    saved = world.fauna.get_state()
    assert "gene_count" not in saved
    assert saved["genes"].shape[1] == GENE_COUNT
    assert world.species.records()[0].centroid.shape == (GENE_COUNT,)


def test_an_old_save_loads_with_18_genes_at_their_neutral_value(config: Config) -> None:
    state = io.loads((FIXTURES / "saves" / "v13.lzma").read_bytes())
    world = World.restore(_on(config), state)
    fauna = world.fauna
    assert fauna.genes.shape == (fauna.count, NEEDS_GENE_COUNT)
    assert (fauna.genes[:, GENE_COUNT:] == NEEDS_GENE_NEUTRAL).all()
    np.testing.assert_array_equal(fauna.genes[:, :GENE_COUNT],
                                  np.asarray(state.subsystems["fauna"]["genes"]))  # fmt: skip
    for record in world.species.records():
        assert record.centroid.shape == (NEEDS_GENE_COUNT,)
        assert (record.founding[GENE_COUNT:] == NEEDS_GENE_NEUTRAL).all()
    world.step(DAY_S)
    saved = world.fauna.get_state()
    assert saved["gene_count"] == NEEDS_GENE_COUNT
    again = World.restore(_on(config), io.loads(io.dumps(world.snapshot())))
    assert again.state_hash() == world.state_hash()
    assert again.fauna.genes.shape[1] == NEEDS_GENE_COUNT
    # The same world loaded with the needs off drops the genes again.
    off = World.restore(config, world.snapshot())
    assert off.fauna.genes.shape[1] == GENE_COUNT
    assert "gene_count" not in off.fauna.get_state()


def test_a_step_3_save_with_water_and_14_genes_loads_neutral(config: Config) -> None:
    state = io.loads((FIXTURES / "saves" / "v13.lzma").read_bytes())
    world = World.restore(_on(config), state)
    world.step(DAY_S)
    tree = world.fauna.get_state()
    # As step 3 wrote it: water, and genomes of 14 genes with no gene_count.
    del tree["gene_count"]
    tree["genes"] = tree["genes"][:, :GENE_COUNT].copy()
    tree["ancestors"] = tree["ancestors"][:, :GENE_COUNT].copy()
    water = tree["water"].copy()
    world.fauna.set_state(tree)
    assert world.fauna.genes.shape[1] == NEEDS_GENE_COUNT
    assert (world.fauna.genes[:, GENE_COUNT:] == NEEDS_GENE_NEUTRAL).all()
    np.testing.assert_array_equal(world.fauna.water, water)
