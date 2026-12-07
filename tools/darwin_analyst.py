"""Analizzatore dell'evoluzione per The Darwin Extension."""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from lineage_sim.fauna.genome import Gene
from lineage_sim.state.io import loads


def analyze(save_path: Path):
    if not save_path.exists():
        print(f"File {save_path} non trovato.")
        return

    data = loads(save_path.read_bytes())
    sp = data.subsystems["species"]
    fauna = data.subsystems["fauna"]
    t_days = data.t_ms / (1000 * 86400)
    t_years = t_days / 365.0

    print("=" * 60)
    print(" REPORT EVOLUTIVO — THE DARWIN EXTENSION")
    print(f" Tempo simulato: {t_years:.2f} anni ({int(t_days)} giorni)")
    print(f" Popolazione viva: {len(fauna['genes'])} individui")
    print(f" Specie totali registrate: {len(sp['names'])}")
    print("=" * 60)

    # Classificazione Archetipi
    archetypes = {
        "Apex Predator": [],
        "Emerging Hunter": [],
        "Armored Colossus": [],
        "Swift Forager": [],
        "Aquatic Skimmer": [],
        "Generalist Grazer": [],
    }

    living_species = []
    for i in range(len(sp["names"])):
        members = sp["members"][i]
        if members > 0:
            c = sp["centroid"][i]
            name = sp["names"][i]
            size = c[Gene.SIZE]
            diet = c[Gene.DIET]
            speed = c[Gene.SPEED]
            armour = c[Gene.ARMOUR]
            jaw = c[Gene.JAW]
            aquatic = c[Gene.AQUATIC]

            # Determinazione Archetipo
            if diet >= 0.45 or (diet >= 0.30 and jaw >= 0.85):
                arch = "Apex Predator" if diet >= 0.5 else "Emerging Hunter"
            elif armour >= 0.60 and size >= 0.40:
                arch = "Armored Colossus"
            elif aquatic >= 0.40:
                arch = "Aquatic Skimmer"
            elif speed >= 0.75 and size <= 0.35:
                arch = "Swift Forager"
            else:
                arch = "Generalist Grazer"

            archetypes[arch].append((i, name, members, c))
            living_species.append((i, name, members, arch, c))

    print(f"\n[ DISTRIBUZIONE ARCHETIPI NELLE {len(living_species)} SPECIE VIVENTI ]")
    for arch, group in archetypes.items():
        print(f"\n* {arch.upper()} ({len(group)} specie):")
        if not group:
            print("  (nessuna specie in questa nicchia al momento)")
        for idx, name, count, c in group:
            print(
                f"  - #{idx} '{name}' ({count} membri) | Dieta: {c[Gene.DIET]:.2f}, "
                f"Taglia: {c[Gene.SIZE]:.2f}, Velocità: {c[Gene.SPEED]:.2f}, "
                f"Corazza: {c[Gene.ARMOUR]:.2f}, Mascella: {c[Gene.JAW]:.2f}, "
                f"Acqua: {c[Gene.AQUATIC]:.2f}"
            )

    # Statistiche di divergenza genetica
    centroids = np.array(
        [sp["centroid"][i] for i in range(len(sp["names"])) if sp["members"][i] > 0]
    )
    if len(centroids) > 1:
        dist_matrix = np.abs(centroids[:, None, :] - centroids[None, :, :]).mean(axis=-1)
        max_dist = dist_matrix.max()
        mean_dist = dist_matrix.sum() / (len(centroids) * (len(centroids) - 1))
        print("\n[ INDICE DI RADIAZIONE ADATTATIVA ]")
        print(f"  Distanza genetica media tra specie viventi: {mean_dist:.4f} (vanilla ~0.03)")
        print(f"  Divergenza massima registrata: {max_dist:.4f}")

    print("\n" + "=" * 60)


if __name__ == "__main__":
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("runs/darwin-deep/saves/0.lzma")
    analyze(path)
