# Similar projects and papers: GPU artificial life and large-scale ecology

Research date: 2026-11-13. Web only, no code touched.

## How to read this document

Every claim carries a reading level:

- **[FULL]**: I read the full text or the full page of the source.
- **[PART]**: I read part of the source (page truncated, or only the sections the tool returned).
- **[ABS]**: only an abstract, a search snippet or a landing page. Treat as unverified detail.
- **[MEM]**: background knowledge I did not verify in this session. Marked so you can discount it.

"Not found" means I looked and the figure was not in what I read. I have not filled any gap with a guess.
Sources I never reached (Tierra, Creatures, Primordial/Cell Lab, Species ALRE, Genesis, SEIB-DGVM, Brax) are listed at the end as not researched.

---

## 1. Project-by-project comparison

### 1.1 FLAME GPU 2 (agent-based models on GPU)

- Links: paper <https://eprints.whiterose.ac.uk/199416/> (DOI 10.1002/spe.3207, open access PDF); docs <https://docs.flamegpu.com>; benchmark repo <https://github.com/FLAMEGPU/FLAMEGPU2-circles-benchmark>.
- Reading: **[FULL]** for the paper PDF (Richmond et al., Software: Practice and Experience, 2023). **[ABS]** for the docs pages (the fetch returned only navigation) and for the GitHub discussion on random seeds (search snippet).
- What it simulates: a general framework, not an ecology. Benchmarks are a continuous-space "circles" particle model and a Sugarscape (resource-gathering agents on a grid).
- Scale: circles model, 1M agents at 0.003 s per step with spatial messaging and runtime compilation (V100, paper conclusion). Up to 200M circle agents fit on one 32 GB V100; the authors estimate 500M on an 80 GB A100 (an estimate, not a measurement). Sugarscape: 16M agents at about 1 s per step; they estimate more than 100M feasible on a V100 (estimate).
- Parallelism: one thread per agent, agent functions compiled at runtime (RTC), about 2x faster than non-RTC in brute-force messaging. Concurrent execution of independent agent functions and "ensembles" (many runs at once) give 10x and 3.5x speedups over their baseline.
- Neighbour queries: messaging with two modes. Brute force (every agent reads every message) and spatial (messages binned into a uniform grid). In their sweep spatial wins at small radii; brute force only catches up when about 50% of all messages are inside the radius. Periodically sorting agents by the same spatial bin improves cache use, and per-step sorting was optimal for chaotic movement.
- Determinism: the paper says the order of atomic operations "is non deterministic and determined by the GPU's execution model", and that competition for a resource should be resolved with its sub-model approach instead. I did not find a bitwise-reproducibility claim in the paper. The maintainers say (search snippet, **[ABS]**) that random state is per thread, not per agent, unless agents are never sorted, so spatial messaging breaks per-agent streams; the workaround is to key a curand state by agent ID yourself.
- Ecology features: none built in. Conflict resolution (several agents want the same cell) is done with a recursive "sub-model" that repeats proposal and acceptance until nobody is unresolved; in Sugarscape it converged in far fewer than the theoretical maximum of 9 rounds.
- Transferable: the grid-binned neighbour search with periodic spatial sort; a rule that any contested resource (a fruit, a prey, a cell) is resolved by a proposal/accept pass, never by atomics whose order matters; per-agent RNG streams keyed by ID.

### 1.2 Neural MMO 2.0 (OpenAI origin, now independent)

- Links: <https://arxiv.org/abs/2311.03736>, <https://neuralmmo.github.io>.
- Reading: **[PART]** (PDF text extracted, sections 2, 5 and 6 read; the rest skimmed).
- What it simulates: procedural maps with resources to forage, NPCs, combat (melee, range, magic), professions and a market. It is a reinforcement-learning benchmark, not an evolution simulator.
- Scale: standard setting 128 agents, supports 1 to 1024 per environment. Engine speed: about 3,000 agent steps per CPU core per second, up from 800-1,000 in v1 (random actions, mortality disabled so dead agents cost nothing). One action equals 0.6 s of game time.
- Parallelism: CPU, Python with a vectorised datastore; many environments in parallel for training. No GPU simulation.
- Determinism: not stated in what I read.
- Neighbour queries: not described in what I read.
- Ecology: foraging, NPC combat, trade. The authors themselves note that an overly broad "survive" objective "invariably promotes dominant strategies" and is hard to balance (section 6).
- Transferable: the number "3,000 agent steps per core per second" is a useful CPU baseline for a Python engine with vectorised state. The warning about dominant strategies applies to Lineage's fight and pack rules.

### 1.3 ALIEN (Artificial Life Environment, Christian Heinemann)

- Links: <https://github.com/chrxh/alien>, <https://alien-project.org>.
- Reading: **[PART]** (GitHub README via fetch; no paper found, no benchmark page found).
- What it simulates: a 2D particle engine for soft bodies and fluids. Creatures are networks of "cells" with typed functions (README lists 15 types: sensors, muscles, weapons, constructors and others), each cell with a small neural network, driven by an evolvable genome. Selection comes from limited energy, predation and competition for space; no fitness function.
- Scale: README claims "millions of particles in real time". No world size, frame rate or hardware benchmark given. I found no independent number.
- Parallelism: the whole physics is CUDA; AMD via HIP/SCALE is experimental; rendering is Vulkan with CUDA interop. Needs NVIDIA compute capability 7.5 or higher.
- Determinism: not addressed in the README.
- Neighbour queries: not described in what I read.
- Ecology: radiation sources and layers vary conditions; predation by weapon cells; no explicit food-variety system found.
- Transferable: proof that a whole artificial-life world can live on the GPU, including rendering without a CPU round trip. The body-as-graph design is far from Lineage's genome, so copy the architecture idea (state stays on the GPU, the renderer reads it in place), not the model.

### 1.4 The Bibites (Leo Caussan)

- Links: <https://www.thebibites.com/>, <https://thebibites.itch.io/the-bibites>, wiki <https://the-bibites.fandom.com/wiki/Bibites>.
- Reading: **[ABS]** (home page, itch devlog snippet, wiki snippet). Closed source.
- What it simulates: 2D creatures with an evolving neural-network brain (starts empty, connections added by mutation), physics, internal organs and an energy system. Genes include Diet, SpeedRatio, SizeRatio, ViewRadius. Diet is a continuous value; from 0.5.0 mouth hitbox size and grab strength depend on it (herbivores wide mouth, weak grab). Pellets can be plant or meat (dead bibites become meat); zones set pellet type, size and fertility.
- Scale, speed, threading, determinism: not found. A changelog warns that high pellet counts hurt performance.
- Transferable: one continuous diet gene that couples mouth, grab and digestion is a simple way to get herbivore, omnivore and predator from one genome instead of three classes. Per-zone food settings are a cheap way to make habitats.

### 1.5 biosim4 (David R. Miller)

- Links: <https://github.com/davidrmiller/biosim4>.
- Reading: **[PART]** (README via fetch).
- What it simulates: creatures with a genome compiled into a small neural net, in a 2D grid; selection by a survival criterion each generation (generational, not continuous). Pheromone-like signals.
- Scale: no population or grid size and no speed in the README (only an example line "Gen 1, 2290 survivors", which is a survivor count).
- Parallelism: the per-individual loop is thread-safe and uses OpenMP on CPU; end-of-step and end-of-generation code is single-threaded.
- Determinism: not discussed in the README.
- Neighbour queries: grid with 16-bit indices, and a `visitNeighborhood()` over a circular radius; the README warns large radii are expensive.
- Transferable: the pattern "parallel per-individual phase, then a serial commit phase for moves, births and deaths" is the same shape as a GPU step. The neighbourhood-visit cost warning is the same bottleneck Lineage has.

### 1.6 Polyworld (Larry Yaeger)

- Links: <https://github.com/polyworld/polyworld>, Yaeger papers at <https://www.shinyverse.org/larryy/>.
- Reading: **[ABS]** (README and search snippets only; I did not open the papers).
- What it simulates: agents with genomes, simple metabolism, Hebbian learning in evolved network architectures, and vision as the main sense; predation and mating emerge. One account cites about 300 organisms with 200 neurons per brain (search snippet, secondary).
- Scale, GPU, determinism: not found. It is a C++ OpenGL application; agents see by rendering the world.
- Transferable: energy as the single currency that links metabolism, food and reproduction. Everything else is beyond Lineage's scale target.

### 1.7 EcoSim (Robin Gras, Windsor)

- Links: PLOS ONE 2015 "Speciation without pre-defined fitness functions" <https://pmc.ncbi.nlm.nih.gov/articles/PMC4570812>; the behaviour-model paper and thesis at <https://scholar.uwindsor.ca/etd/5204>.
- Reading: **[ABS]** (search snippets).
- What it simulates: three trophic levels (grass, prey, predators); each individual has a genome and an evolving fuzzy cognitive map as behaviour model (fear, hunger, curiosity). Species emerge from divergence of spatially separated clusters, not from a pre-defined fitness.
- Scale: a 2019 chapter claims "hundreds of thousands" of individuals (claim, not verified). Hardware, speed, determinism: not found.
- Transferable: this is the closest published relative of Lineage's "species by genetic clustering". Worth reading in full before redesigning speciation (see section 6).

### 1.8 Madingley general ecosystem model (Harfoot et al. 2014)

- Links: <https://pmc.ncbi.nlm.nih.gov/articles/PMC3995663> (PLOS Biology 12(4): e1001841), code and data at <https://datadryad.org/dataset/doi:10.5061/dryad.5m96v>.
- Reading: **[PART]** (first 100,000 of 215,000 characters; the last half, including run-time and hardware details, not read).
- What it simulates: all heterotrophs from 10 microgram to 150,000 kg body mass, as cohorts of identical individuals, on a global grid, with autotroph stocks. Herbivores, omnivores and carnivores, ectotherms and endotherms.
- Scale: main runs used 1 degree focal cells and a 2 degree global grid from 65N to 65S; monthly steps for 1,000-year runs. About 1,000 cohorts per cell at start (112 per terrestrial functional group); when a user threshold (500 to 10,000 tested) is exceeded, the most similar cohort pairs merge. Run time and hardware: not read.
- Parallelism: not read. Cells are independent except for dispersal, so a cell-parallel design is implied (my inference).
- Determinism: cohort action order is randomised each step; results reported as ensembles of 10 replicate runs. No bitwise claim.
- Ecology rules worth copying:
  - Metabolic cost follows a power law in body mass; endotherms held at 310 K, ectotherms follow ambient temperature (so lifestyle sets the energy bill).
  - Predation uses a Holling Type III functional response, with an optimal prey-to-predator size ratio and handling time that grows with prey mass and falls with predator mass.
  - Herbivory is limited to leaves, flowers, fruits and seeds; attack rate scales with herbivore mass.
  - Dispersal: diffusive (distance depends on mass), and active when density or starvation passes a threshold.
- Findings and pitfalls: terrestrial herbivore-to-producer biomass ratio 0.98% against 0.93% empirical; predicted mortality too high for large organisms; heterotroph-to-autotroph ratios off by orders of magnitude at several sites; chaotic marine biomass swings which the authors attribute to the monthly step (a daily step was more stable but impractical for long runs). The excerpt says all trophic levels persisted without perturbation.
- Transferable: cohorts (merge similar individuals) are the standard way to reach large populations in a scientific model, but they conflict with Lineage's individual genomes and brains; a "far-away population is a cohort" level of detail is possible but is a large design change. The mass-scaled metabolism and Holling III predation are cheap to add.

### 1.9 Tierra and Avida

- Reading: **[ABS]** for Avida (search snippets only); Tierra: nothing retrieved, background only **[MEM]**.
- Avida: each organism runs its own genome on a virtual CPU in its own protected memory (unlike Tierra, per the snippet). Used for experiments such as high-mutation-rate studies; one snippet says over a billion genotypes were scrutinised in a similar experiment. No GPU, no spatial ecology.
- Transferable: the experiment discipline (replicates, logged genotypes, measured claims), not the mechanics.

### 1.10 Lenia and Flow-Lenia

- Links: <https://arxiv.org/abs/2506.08569> (Flow-Lenia, Artificial Life 31(2), 2025), <https://arxiv.org/pdf/2212.07906>, Chan <https://arxiv.org/pdf/2005.03742>.
- Reading: **[ABS]** (search snippets).
- Continuous cellular automata run on GPU (JAX). Flow-Lenia is mass-conservative and localises the rule parameters so several species coexist in one world. I found no benchmark numbers.
- Transferable: mass conservation as a cheap guard against energy and population blow-ups. Not otherwise close to Lineage's design.

### 1.11 EvoJAX (Google)

- Links: <https://arxiv.org/abs/2202.05008>, <https://github.com/google/evojax>.
- Reading: **[ABS]**.
- Neuroevolution toolkit on JAX for TPU and GPU; population, network and task all compiled. Paper claims solutions in minutes on one accelerator instead of hours or days on CPU; a Google Cloud blog says 10-20x on some tasks. It evolves fixed-size populations against a fitness, so it is not an ecology engine.
- Transferable: it shows that many small networks batched into one tensor operation is the pattern that wins on accelerators.

### 1.12 Tools for the GPU layer

- **NVIDIA Warp**: Python kernels compiled to CUDA. Deterministic mode docs <https://nvidia.github.io/warp/stable/user_guide/execution_and_performance/deterministic_execution.html> **[FULL]**. Modes: `NOT_GUARANTEED` (default), `RUN_TO_RUN` (same GPU architecture), `GPU_TO_GPU` (across architectures, slower). Float atomics are the main source of non-determinism. The page's own measurements (RTX 4090, CUDA 12.4): slot-allocation atomics 6-8x slower in deterministic mode (0.022 ms to 0.165 ms at 1,048,576 writes); `GPU_TO_GPU` 172 ms against 1.46 ms for one contended accumulation at 1,048,576 writes. The page says nothing about hash grids, so I cannot say whether Warp's built-in hash grid is covered by the deterministic mode.
- **JAX**: <https://docs.jax.dev/en/latest/random-numbers.html> **[FULL]**. Explicit keys, Threefry counter-based PRNG, `split` is deterministic; output does not depend on op reordering. The page gives no guarantee across backends or versions, and no sequential-equivalence guarantee (drawing 3 values one at a time differs from drawing shape (3,)).
- **PyTorch**: <https://docs.pytorch.org/docs/2.15/notes/randomness.html> **[FULL]**. States that "completely reproducible results are not guaranteed across PyTorch releases, individual commits, or different platforms", and not necessarily between CPU and GPU. `torch.use_deterministic_algorithms(True)` raises an error for ops without a deterministic version (example: CUDA `index_add_`).
- **Taichi**: <https://docs.taichi-lang.org/blog/acclerate-collision-detection-with-taichi> **[ABS]**. Grid-based neighbour search "hundreds of times" faster than brute force in their collision example; a community SPH project reports about 1.74M particles at about 80 FPS on an RTX 3090 using prefix-sum counting sort (community number, not official). Nothing found on determinism.
- **CuPy**: NumPy-compatible API; the swap pattern `xp = cupy or numpy` is standard (tutorial snippet **[ABS]**). Benchmarks must synchronise the device or they only measure launch overhead.
- **Numba CUDA**: not researched.

---

## 2. Q1: where does the GPU beat the CPU, and which framework

What the evidence supports, and what it does not:

- **No source measured the crossover for per-creature neural brains plus neighbour search.** I searched for a predator-prey benchmark across NumPy, PyTorch and CuPy and found none. Anything below that looks like a threshold is an inference from adjacent figures, and Lineage should measure its own.
- Adjacent evidence:
  - A GPU port of a small agent-based stock-market model (Genoa model, **[ABS]**) found no GPU gain below about 350 agents; larger counts favoured the GPU.
  - The AMBR library documentation (**[ABS]**) recommends vectorised NumPy on CPU for roughly 2,000 to 500,000 agents and GPU for around a million. This is a recommendation, not a measurement, and it is for simple agents.
  - FLAME GPU 2 (**[FULL]**) reports its fastest spatial case at 1M agents in 0.003 s per step, which sets the order of magnitude for a well-written GPU neighbour search with trivial per-agent work.
  - Neural MMO 2.0 (**[PART]**) runs about 3,000 agent steps per core per second on CPU with a vectorised datastore, a rough ceiling for "Python plus arrays" per-agent logic with much richer actions than Lineage's.
- Reasoning for Lineage (inference, not a source): the cost that grows fastest is the N x N distance matrix, so the gap opens first there. At 100-200 creatures that matrix is about 10^4 to 4x10^4 entries and a CPU handles it; at 10,000 creatures it is 10^8 entries per step, which no single CPU thread in NumPy does in real time, while a grid-binned search makes it roughly proportional to N. So the first win should come from replacing N x N with a cell list, even on CPU, before any GPU port. The GPU is then justified when the brain batch (29 inputs, one hidden layer, N creatures, one matrix multiply) and the grid search both live on the device and data stay there between steps. Practical rule of thumb to test: expect the GPU to start paying off in the low thousands of creatures, and to be clearly ahead at the 10,000 target. This number is my estimate and should be replaced by a sweep.
- Transfer cost is the trap: copying arrays host to device every tick can erase the gain (CuPy tutorial, **[ABS]**). The state of creatures, flora grid and neighbour grid should stay on the device, with only a small snapshot copied out for the renderer and saves.

Framework fit, for this design (state on device, custom neighbour kernel, determinism wanted, Windows desktop, Python/NumPy code base):

| Framework | Fit | Reason from the sources |
|---|---|---|
| NVIDIA Warp | Best fit for the whole simulation step | Python kernels, deterministic modes documented, GPU only on NVIDIA; the page I read does not cover its hash grid |
| PyTorch | Best for the brains alone (batched matmul) | Mature, but its docs give no cross-platform reproducibility guarantee |
| JAX | Good if the whole step is rewritten functionally | Explicit keys give clean reproducible randomness; variable population size (births, deaths) fights fixed-shape compilation |
| CuPy | Easiest first port of the existing NumPy code | Same API; but custom neighbour kernels need RawKernel |
| Taichi | Plausible for grid and particle kernels | Examples exist; determinism undocumented in what I found |
| FLAME GPU 2 | Most proven at scale, least flexible for a custom NN brain | Needs C++/CUDA or its Python layer; strong neighbour-search results, per-agent RNG caveat |
| Numba CUDA | Not researched | |

This recommendation (Warp for the step, or CuPy as a stepping stone) is my judgement from the table; no source ranks the frameworks.

---

## 3. Q2: determinism and reproducibility on GPU

Findings from the sources:

1. **The root cause is order, not randomness.** Float atomics add in whatever order threads arrive, and float addition is not associative (Warp docs, FLAME GPU paper). Slot allocation (`slot = atomic_add(counter)`) has the same problem for integers: which creature gets which slot depends on thread timing.
2. **Reproducibility has levels.** Warp names them: not guaranteed, same GPU architecture, across architectures. PyTorch says outright that it does not promise results across releases, commits or platforms, nor between CPU and GPU. So a GPU run is reproducible on the same machine, driver and library version, not "forever".
3. **RNG is solvable by design.** JAX's counter-based Threefry with explicit keys gives order-independent randomness. The same idea in any framework: derive each random number from (world seed, tick, creature ID, purpose), never from a shared stateful stream. FLAME GPU's discussion confirms the failure mode: a per-thread stream breaks as soon as agents are sorted.
4. **Cost of determinism.** In Warp's own measurements, deterministic slot allocation was 6-8x slower than ordinary atomics in the cases measured, but in the same page's high-contention accumulation `RUN_TO_RUN` was faster than plain atomics (0.193 ms against 1.46 ms). The cost depends on contention. These are local RTX 4090 numbers, not guarantees.
5. **Conflicts are resolved by protocol, not by locks.** FLAME GPU 2 uses proposal then acceptance rounds. Madingley randomises cohort action order each step.

What this means for Lineage's rule "saves that outlive code": a GPU version cannot promise bit-identical replays across machines or library updates. Realistic options are (a) keep the CPU engine as the reference and treat the GPU version as statistically equivalent, tested by distributions (population, species counts) over many seeds, as Madingley does with 10-run ensembles; or (b) use integer or fixed-point arithmetic for the state that matters (energy, positions) so ordering cannot change sums, and sort before every scatter. I did not find a project that reports achieving bitwise cross-GPU reproducibility for a full ecology; this is an open point to test.

---

## 4. Q3: what ecological realism these projects needed

Evidence is thinner here than for the GPU questions. What the sources I read actually say:

- **Metabolism by body size and lifestyle** (Madingley, **[PART]**): power-law metabolic cost in body mass, with ectotherm and endotherm differing. Maps directly to Lineage's "energy scaling by lifestyle".
- **Predation needs a saturating functional response and a size window** (Madingley): Holling Type III and an optimal prey-to-predator size ratio. A saturating response is the standard way to stop predators from eating prey to zero. Madingley reported all trophic levels persisting unperturbed (excerpt only).
- **Herbivory restricted to plant parts** (Madingley): leaves, flowers, fruits, seeds. A food-variety layer for Lineage (hard, spiny, toxic) fits this.
- **Dispersal triggered by starvation or density** (Madingley): gives local refuges and recolonisation, which helps persistence.
- **Time step matters** (Madingley): the monthly step gave chaotic swings in a seasonal marine cell; a daily step was more stable. A coarse tick can create instability that looks ecological.
- **Predators and prey in individual-based models** (search snippets, **[ABS]**, not fully read):
  - In a spatial model, intermediate prey sensitivity to predators gave the highest persistence of the predator-prey system.
  - Spatial predator-prey arms races can end in extinction of either side.
  - A model with evolution plus direct competition between two predator species was stable, while the same model without evolution never allowed the two to coexist.
  - Links: <https://arxiv.org/pdf/q-bio/0611023>, <https://ar5iv.labs.arxiv.org/html/1711.05208>.
- **Dominant strategies** (Neural MMO 2.0, **[PART]**): a broad survival objective keeps selecting the same dominant strategy; balance is hard.
- **Mass conservation** (Flow-Lenia, **[ABS]**): conserving mass lets several species coexist in one world.
- **Continuous diet gene** (Bibites, **[ABS]**) instead of fixed classes.

Pitfalls to expect (partly inference, labelled): predators dying out when prey are too fast or too few; prey running away from everything including food when sensitivity is too high; herbivore booms that strip the flora grid; a coarse time step producing oscillations. The sources support the first two only loosely (spatial predator-prey model snippets); I found no developer write-up of "predators always die out" for The Bibites, Polyworld or Species.

---

## 5. Q4: what Lineage should copy, in order

1. **Cell-list neighbour search before any GPU port.** Bin creatures into a uniform grid with cell size at least the sense radius, and re-sort creature arrays by cell periodically. Evidence: FLAME GPU 2 (spatial beats brute force except when about half of all agents are in range; per-step sort optimal when movement is chaotic), Taichi collision example (hundreds of times faster than brute force). This removes the N x N bottleneck on CPU too, and any framework needs it.
2. **Per-creature RNG derived from (seed, tick, creature ID, purpose).** Counter-based, as JAX's Threefry. Evidence: JAX docs, FLAME GPU per-thread caveat. This is what makes any later GPU port testable against the CPU engine.
3. **Contested actions resolved by propose-and-accept passes**, never by atomics whose order matters (FLAME GPU 2). Covers eating the same fruit, attacking the same prey, taking the same cell, and pack hunts.
4. **Keep all state on the device; copy out only snapshots** for the renderer, saves and stats (ALIEN's architecture; CuPy transfer-cost warning). Pick Warp or CuPy for the first GPU experiment, with PyTorch only for the brain batch if wanted, and sweep N from 500 to 50,000 to find the real crossover on the owner's hardware.
5. **Define reproducibility in two tiers.** Same machine and same versions: exactly repeatable (Warp `RUN_TO_RUN`-style). Across machines or versions: statistical equivalence over seeded ensembles (Madingley, PyTorch docs). Version the save format separately from the engine (this matches the existing "saves outlive code" rule).
6. **Mass-scaled metabolism with lifestyle terms**, and a saturating predation response with a prey-size window (Madingley). Cheap to add, and it is the main lever against predators eating prey to zero.
7. **Diet as a continuous gene** tied to mouth size and digestion (Bibites), plus plant parts as separate food types with different hardness, spines and toxins (Madingley's herbivory rule). One genome then yields herbivores, omnivores and predators.
8. **Starvation- and density-triggered dispersal** (Madingley) and per-zone food settings (Bibites) to build refuges.
9. **Keep the tick short enough** that population dynamics are not an artefact (Madingley's monthly versus daily step).
10. **Read EcoSim in full before changing species clustering**; it is the closest published design to genetic-cluster speciation.
11. **Do not adopt cohorts or particle-body models** unless the individual brain is abandoned for far-away populations: Madingley cohorts and ALIEN bodies solve a different problem.

---

## 6. Not researched (so no claims made)

Tierra (primary source), Creatures series, Primordial / Cell Lab, Species: ALRE (search returned only listings), Genesis and other GPU physics simulators, Brax, SEIB-DGVM, size-structured predator-prey IBMs beyond the snippets above, Numba CUDA performance. The Madingley second half (run time, hardware) and the Polyworld and EcoSim papers themselves were not read.

## Sources opened

- FLAME GPU 2 paper PDF: <https://eprints.whiterose.ac.uk/199416/>
- Neural MMO 2.0: <https://arxiv.org/pdf/2311.03736>
- Madingley: <https://pmc.ncbi.nlm.nih.gov/articles/PMC3995663>
- ALIEN: <https://github.com/chrxh/alien>
- biosim4: <https://github.com/davidrmiller/biosim4>
- Polyworld: <https://github.com/polyworld/polyworld>
- Warp deterministic execution: <https://nvidia.github.io/warp/stable/user_guide/execution_and_performance/deterministic_execution.html>
- JAX random numbers: <https://docs.jax.dev/en/latest/random-numbers.html>
- PyTorch randomness: <https://docs.pytorch.org/docs/2.15/notes/randomness.html>
- The Bibites: <https://www.thebibites.com/>
