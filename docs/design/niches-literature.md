# Where creatures stay: what the field says, and what to build

> Written 2026-11-12 after the terrain cost failed to make niches (`needs.md` §17). It is a short
> reading of four lines of ecology theory, from search results and abstracts (the full papers were
> not read), and what each says to a simulation like this one.

## What the measurements say

A cost for walking on slopes and in forests, even with a brain that feels it, did not make niches:
a strong instinct to avoid dear ground split one world and emptied the hunters of three; a weak
one made nothing. The cost only *punishes*. N1, N4, N7 and N9 all need the same thing: a reason to
be in one place and not another.

## Four lines of theory

**1. Spatial refuges stabilise predator and prey (Huffaker's tradition).** Huffaker's experiments
and the models after them show that spatial heterogeneity, a place where prey are harder to catch
or predators slower, can turn an unstable predator-prey pair into a lasting one. A heterogeneous
habitat lets prey persist and keeps the predator fed. A refuge that is too large lets prey escape
regulation; too small, and prey go extinct (Crowley's model of a saturable refuge finds those two
goals pull against each other). Sources: [Revisiting the stability of spatially heterogeneous
predator-prey systems](https://arxiv.org/pdf/1509.03192);
[Self-organisation, scale and stability in a spatial predator-prey interaction](https://strathprints.strath.ac.uk/id/eprint/41755);
[Crowley, saturable refuge](https://d.lib.msu.edu/etd/43366/FULL_TEXT/download).

**2. The ideal free distribution (Fretwell and Lucas, 1970).** Free animals spread over patches
until each patch pays the same; a patch that is worse is left empty, or is occupied until its
payoff falls to the others'. With several species and strong competition the result is **habitat
segregation** (Křivan and Sirot, 2002). The lesson for us: niches come from patches that pay
*differently for different bodies*, and a cost without a payoff just empties the patch.
Sources: [Křivan, Cressman, Schneider 2008](https://fix.prf.jcu.cz/~krivan/clanky/KrivanCressmanSchneider-TPB-2008.pdf);
[Křivan and Sirot 2002](https://fix.prf.jcu.cz/~krivan/clanky/KrivanSirot-AmNat-2002.pdf).

**3. The landscape of fear.** Prey trade food for safety: they accept poorer food where the
predator's success is lower, and a predator's success varies in space with cover and terrain. The
map of risk, not only the map of food, decides where prey are found; and the best food is often
where predators wait ("death traps", Schmidt and Kuijper 2015). Sources:
[Fardell et al. 2021](https://www.frontiersin.org/journals/ecology-and-evolution/articles/10.3389/fevo.2021.750094/pdf);
[Schmidt and Kuijper 2015](https://link.springer.com/article/10.1007/s13364-015-0229-x).

**4. The selfish herd (Hamilton, 1971).** A prey animal is safer among others (dilution: its share
of the risk falls with group size; the edge is the most exposed place), and vigilance is shared. So
a group forms where being alone is dearer than being near others, and it is a property of the
**predator's success**, not an attraction. Sources:
[Hamilton 1971](https://www.nature.com/articles/293466a0);
[Safety in numbers](https://cob.silverchair.com/jeb/article/220/24/4551/18773/Safety-in-numbers).

## What they have in common, and the one mechanism proposed

In all four, structure in space comes from **how the chance of being caught varies from place to
place and from group to group**, set against the food each place gives. Ours has the food side
(and water) and no risk side: `creature.kill_chance` does not look at where the prey stands or who
stands beside it.

One change would serve the four missing criteria at once: **let the kill chance depend on the
ground and on the company**.

- *Terrain refuge (N9, N4).* The kill chance is multiplied by the ratio of the hunter's terrain
  effort to the prey's at the prey's cell (`creature.terrain_effort`, already built): a small
  climber on a slope, a small body in a forest, is hard to catch. Mountains and forests become
  refuges with a price (poor food), as the refuge theory asks.
- *Dilution and shared watch (N7).* The kill chance falls with the number of prey of the same kind
  within a few cells (each member's share of the risk), more at the middle of a group than at its
  edge. Groups then pay off for the prey, which is why they exist in the theory.
- *Hunting grounds (the owner's pools).* Prey come to water to drink; a hunter that waits there
  has a higher chance (prey that is drinking is held to the spot). Pools are a hunting ground with
  a risk for the prey that need them.
- *Keep the refuge in proportion.* Crowley's warning: too large a refuge lets prey escape
  regulation, so the effect is bounded by a parameter and checked by the hunters' numbers (they
  must not die out, as with the strong avoidance).

It needs no new gene and no wider brain: the terrain senses and the instinct already built (off
by default) are what lets prey use the refuge.

## Measuring it

N9 and N4 on 20 seeds (`tools/montecarlo.py`), and, as the guard, the hunters at the end of a run
(they must stay near 30) and N5. The long worlds (`tools/evolve.py`, centuries) show whether it
holds over many generations: niches that exist at year 3 and are gone at year 300 are not niches.
