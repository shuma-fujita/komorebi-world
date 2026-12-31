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
