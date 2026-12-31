# Experimental MVT export

Run **Generate XYZ Z15 MVT from saved Geofabrik PBF** manually on main. It restores the existing Kanto download artifact, verifies its checksum and never downloads from Geofabrik. Existing JSON generation/publication remains unchanged.

- partial (default): center latitude/longitude, odd grid_size (default 5).
- all: every nonempty Z15 tile containing selected OSM features from the saved file. No rectangle of empty ocean tiles is emitted.
- pbf_file selects a filename inside the existing Kanto artifact; other artifact producers are not yet supported.
- Output: raw MVT 2.1, extent 16384, EPSG:3857 XYZ, 15/x/y.mvt, manifest.json and SOURCE.txt. Empty partial tiles are listed in manifest.
- Buildings retain whole footprints and may occur in adjacent tiles; consumers must deduplicate by osm_type and osm_id. Other geometry is clipped. OSM IDs are strings to preserve precision. The experimental layers retain scalar OSM tags; this is not a complete OSM editing source.
- A single export pass (osmium internally assembles areas in multiple passes) distributes features through a temporary SQLite store instead of scanning the PBF for every tile.
- No production publication, scheduling or Play/Builder notification. Full Kanto runtime/disk and real-data completeness are unverified. No Brotli output yet.
- Data © OpenStreetMap contributors, ODbL 1.0.

## Publication (manual, separate from conversion)

Run **Publish XYZ Z15 MVT snapshot** on main, with `mvt_run_id` set to a successful generation run (first 25-tile run: `52890288200`). It restores that artifact only, validates its manifest, MVT and identity, creates Brotli sidecars, and commits only `komorebi3d/maps/data/mvt-z15/`. No Geofabrik/PBF download or conversion occurs. The publication summary gives the exact immutable commit URLs.

- Base: `https://raw.githubusercontent.com/shuma-fujita/komorebi-world/<publication-sha>/komorebi3d/maps/data/mvt-z15/`
- `manifest.json`, `SOURCE.txt`, `15/{x}/{y}.mvt` and `15/{x}/{y}.mvt.br`.
- Raw MVT is the immediately usable browser path; .br is an explicit compressed payload, not a promise of HTTP Content-Encoding. Consumers must explicitly decompress it (or a future host must serve the correct encoding).
- Read the manifest and all tiles from the same commit. The manifest includes both sizes/checksums and PBF/generation provenance.
- Refuses older PBF snapshots, different input filenames, and reduced published coverage; partial snapshots must encompass the current partial rectangle, or move to all mode. Never publishes missing nonempty tile files.
- This is a small initial Git-backed distribution, not a validated Kanto-wide CDN. Full-area storage, transfer quotas and serving architecture remain to be evaluated. The raw and Brotli copies are intentionally both present for initial consumer compatibility.
- No automatic publishing, Play/Builder notification, editing-data export, legacy JSON deletion or consumer switching in this step. Old JSON will be removed when the new consumer paths are ready, not retained as permanent compatibility code.
