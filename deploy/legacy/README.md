# Legacy files of the first home machine

The units, scripts and config here are the first mini-PC's own setup, kept only until
that machine is moved over to the `terrarium-*` files in `deploy/` (ADR 0025, point 5).
Nothing else in the repository uses them. New installs should use
`deploy/terrarium-kiosk.sh` and the `lineage-terrarium-*` units (`docs/terrarium-kiosk.md`).

The paths inside were updated when the files moved here: the scripts find the repository
two levels up, and the units and the kiosk script read `smerdino.toml` from this folder.
The comments are still in Italian.
