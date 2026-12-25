#!/usr/bin/env python3
"""Export a selected Komorebi 2km tile from Geofabrik Kanto PBF.

Keep the canonical grid rules in split-map-tiles.py. This script creates a
staging tile and index only; it never alters the currently deployed map.
Requires: pip install osmium pyproj shapely ijson
"""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timezone
import importlib.util
import json
from pathlib import Path
import shutil
import tempfile
import time

import osmium
from shapely import wkb
from shapely.geometry import box
from shapely.ops import transform
from shapely.errors import GEOSException

ROOT = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("komorebi_tile_split", ROOT / "split-map-tiles.py")
tile_grid = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(tile_grid)

FACILITY_KEYS = ("shop", "amenity", "tourism", "office", "leisure", "healthcare")
TILE = (0, 0)
MAX_BYTES = 95_000_000


def tags_of(obj):
    return {t.k: t.v for t in obj.tags}


# Narrow allowlist: data collection only; the game decides how to render it.
NATURAL_SURFACES = frozenset(("water", "grassland", "wood", "sand", "beach"))
LANDUSE_SURFACES = frozenset(("grass", "forest", "farmland"))
WATERWAYS = frozenset(("river", "stream", "canal", "ditch", "drain", "riverbank"))

def terrain_area(tags):
    return (tags.get("natural") in NATURAL_SURFACES
            or tags.get("landuse") in LANDUSE_SURFACES
            or tags.get("waterway") == "riverbank"
            or tags.get("man_made") == "bridge")

def terrain_way(tags):
    return (terrain_area(tags) or tags.get("waterway") in WATERWAYS
            or tags.get("bridge", "no") not in ("", "no"))

def legacy_way(tags):
    return any(k in tags for k in ("building", "highway", "railway", *FACILITY_KEYS))

def relevant_way(tags):
    return legacy_way(tags) or terrain_way(tags)

def terrain_relation(tags):
    return tags.get("type") == "multipolygon" and terrain_area(tags)

def way_tiles(element):
    # Legacy grid remains canonical. For new closed area types absent from
    # its area-key list, mark only a temporary placement copy as polygonal.
    tags = element["tags"]
    geometry = element["geometry"]
    if (terrain_area(tags) and tags.get("area") != "no"
            and len(geometry) >= 4 and geometry[0] == geometry[-1]):
        return tile_grid.assigned_tiles({**element, "tags": {**tags, "area": "yes"}})
    return tile_grid.assigned_tiles(element)

def polygon_shape(area, factory):
    return wkb.loads(factory.create_multipolygon(area), hex=True)

def intersects_tile(shape, tile=TILE):
    projected = transform(tile_grid.TRANSFORM.transform, shape)
    half = tile_grid.TILE_M / 2
    east, north = tile_grid.E0 + tile[0] * tile_grid.TILE_M, tile_grid.N0 + tile[1] * tile_grid.TILE_M
    return projected.intersects(box(east-half, north-half, east+half, north+half))

def polygon_records(shape):
    # Full assembled rings, including holes; no clipping or simplification.
    def ring(coords):
        return [{"lat": lat, "lon": lon} for lon, lat in coords]
    return [{"outer": ring(poly.exterior.coords),
             "inners": [ring(inner.coords) for inner in poly.interiors]}
            for poly in shape.geoms]

def relation_record(r, tags):
    return {"type": "relation", "id": r.id, "version": r.version,
            "visible": bool(r.visible), "tags": tags, "members": [
                {"type": {"n": "node", "w": "way", "r": "relation"}.get(m.type, m.type),
                 "ref": m.ref, "role": m.role} for m in r.members
            ]}


def export(pbf: Path, destination: Path, *, minimum_pbf_bytes=100_000_000, minimum_counts=(10, 10, 1), tile=TILE):
    if not pbf.is_file() or pbf.stat().st_size < minimum_pbf_bytes:
        raise ValueError("Kanto PBF is missing or unexpectedly small")
    if destination.exists():
        raise FileExistsError(f"Output already exists (not overwriting): {destination}")
    destination.parent.mkdir(parents=True, exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix=".matsudo-2km-", dir=destination.parent))
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    generated = datetime.strptime(stamp, "%Y%m%d%H%M%S").replace(
        tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")
    tile_id = f"{tile[0]}_{tile[1]}"
    filename = f"tile_{tile_id}_{stamp}.json"
    tile_path = stage / filename
    selected_nodes = set()
    legacy_selected_ways = set()
    area_relations = {}
    selected_areas = {}
    assembled_areas = set()
    factory = osmium.geom.WKBFactory()
    counts = Counter()
    baseline_bytes = 0
    baseline_elements = 0
    started = time.monotonic()
    try:
        with tile_path.open("w", encoding="utf-8") as dest:
            header = {
                "schemaVersion": 1,
                "source": "OpenStreetMap contributors",
                "license": "ODbL-1.0",
                "tile": {
                    "id": tile_id, "gridX": tile[0], "gridY": tile[1],
                    "sizeM": 2000, "generatedAt": generated,
                },
            }
            dest.write(json.dumps(header, ensure_ascii=False, separators=(",", ":"))[:-1])
            dest.write(',"elements":[')
            first = True

            baseline_bytes = len((json.dumps(header, ensure_ascii=False, separators=(",", ":"))[:-1] + ',"elements":[]}\n').encode("utf-8"))

            def emit(element, legacy_record=None):
                nonlocal first, baseline_bytes, baseline_elements
                record = json.dumps(element, ensure_ascii=False, separators=(",", ":"))
                if not first:
                    dest.write(",")
                dest.write(record)
                first = False
                counts[element["type"]] += 1
                if legacy_record is not None:
                    old = json.dumps(legacy_record, ensure_ascii=False, separators=(",", ":"))
                    baseline_bytes += len(old.encode("utf-8")) + bool(baseline_elements)
                    baseline_elements += 1

            class ExportHandler(osmium.SimpleHandler):
                def node(self, n):
                    tags = tags_of(n)
                    if not any(tags.get(k) for k in FACILITY_KEYS) or not n.location.valid():
                        return
                    element = {
                        "type": "node", "id": n.id, "version": n.version,
                        "tags": tags, "lat": n.location.lat, "lon": n.location.lon,
                        "visible": bool(n.visible),
                    }
                    if tile in tile_grid.assigned_tiles(element):
                        selected_nodes.add(n.id)
                        emit(element, element)

                def way(self, w):
                    tags = tags_of(w)
                    if not relevant_way(tags):
                        return
                    try:
                        geometry = [{"lat": n.lat, "lon": n.lon} for n in w.nodes]
                    except osmium.InvalidLocationError:
                        counts["ways_missing_nodes"] += 1
                        return
                    if len(geometry) < 2:
                        return
                    element = {
                        "type": "way", "id": w.id, "version": w.version,
                        "tags": tags, "geometry": geometry,
                        "visible": bool(w.visible),
                        "nodes": [n.ref for n in w.nodes],
                    }
                    old_hit = legacy_way(tags) and tile in tile_grid.assigned_tiles(element)
                    if old_hit or (terrain_way(tags) and tile in way_tiles(element)):
                        if old_hit:
                            legacy_selected_ways.add(w.id)
                        emit(element, element if old_hit else None)

                def relation(self, r):
                    tags = tags_of(r)
                    facility = any(tags.get(k) for k in FACILITY_KEYS)
                    terrain = terrain_relation(tags)
                    if not facility and not terrain:
                        return
                    record = relation_record(r, tags)
                    old_hit = facility and any(
                        (m.type == "n" and m.ref in selected_nodes)
                        or (m.type == "w" and m.ref in legacy_selected_ways)
                        for m in r.members)
                    if terrain:
                        # Area callbacks may precede or follow the relation callback.
                        area_relations[r.id] = (record, old_hit)
                    elif old_hit:
                        emit(record, record)
                    elif facility:
                        counts["relations_not_locatable"] += 1

                def area(self, a):
                    if a.from_way() or not terrain_area(tags_of(a)):
                        return
                    try:
                        shape = polygon_shape(a, factory)
                        if not shape.is_valid:
                            counts["terrain_invalid_areas"] += 1
                            return
                        assembled_areas.add(a.orig_id())
                        if intersects_tile(shape, tile):
                            selected_areas[a.orig_id()] = polygon_records(shape)
                    except (RuntimeError, ValueError, GEOSException):
                        counts["terrain_area_errors"] += 1

            ExportHandler().apply_file(str(pbf), locations=True)
            for rid, (record, old_hit) in area_relations.items():
                polygons = selected_areas.get(rid)
                if polygons:
                    emit({**record, "polygons": polygons}, record if old_hit else None)
                    counts["terrain_multipolygons"] += 1
                elif old_hit:
                    emit(record, record)
            counts["terrain_unassembled_relations"] = len(set(area_relations) - assembled_areas)
            dest.write("]}\n")

        # Strict validation before publishing an artifact. The currently
        # deployed index and JSON are never touched.
        with tile_path.open("r", encoding="utf-8") as stream:
            result = json.load(stream)
        assert result["tile"]["id"] == tile_id
        assert result["tile"]["sizeM"] == 2000
        assert result["source"] == "OpenStreetMap contributors"
        assert result["license"] == "ODbL-1.0"
        assert (result["tile"]["gridX"], result["tile"]["gridY"]) == tile
        assert tile_grid.LAT == 35.78444 and tile_grid.LON == 139.90061
        elements = result["elements"]
        buildings = sum(e["type"] == "way" and bool(e["tags"].get("building"))
                        and len(e.get("geometry", [])) >= 4 for e in elements)
        roads = sum(e["type"] == "way" and bool(e["tags"].get("highway"))
                    and len(e.get("geometry", [])) >= 2 for e in elements)
        facilities = sum(any(e["tags"].get(k) for k in FACILITY_KEYS) for e in elements)
        if buildings < minimum_counts[0] or roads < minimum_counts[1] or facilities < minimum_counts[2]:
            raise ValueError(f"Insufficient map data: buildings={buildings}, "
                             f"roads={roads}, facilities={facilities}")
        for e in elements:
            if e["type"] == "node" and tile not in tile_grid.assigned_tiles(e) or (
                    e["type"] == "way" and tile not in way_tiles(e)
                    and tile not in tile_grid.assigned_tiles(e)):
                raise ValueError(f"Element outside tile: {e['type']}/{e['id']}")
        size = tile_path.stat().st_size
        if size >= MAX_BYTES:
            raise ValueError(f"Tile exceeds safe size: {size:,} bytes")

        index = {"generatedAt": generated, "tiles": {tile_id: filename}}
        (stage / "index.json").write_text(
            json.dumps(index, ensure_ascii=False, separators=(",", ":")) + "\n",
            encoding="utf-8")
        report = {
            "pbf_source": "https://download.geofabrik.de/asia/japan/kanto-latest.osm.pbf",
            "center_wgs84_lat_lon": [tile_grid.LAT, tile_grid.LON],
            "tile_id": tile_id, "tile_size_m": 2000,
            **({"komorebi_spawn_local_x_z_m": [-42, 28]} if tile == TILE else {}),
            "elements": len(elements), "buildings": buildings, "roads": roads,
            "facilities": facilities, "counts": dict(counts),
            "json_bytes": size,
            "legacy_filter_elements": baseline_elements,
            "legacy_filter_json_bytes": baseline_bytes,
            "added_elements": len(elements) - baseline_elements,
            "added_json_bytes": size - baseline_bytes,
            "terrain_ways": sum(e["type"] == "way" and terrain_way(e["tags"]) for e in elements),
            "terrain_relations": sum(e["type"] == "relation" and bool(e.get("polygons")) for e in elements),
            "elapsed_seconds": round(time.monotonic() - started, 2),
        }
        (stage / "validation-report.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8")
        stage.rename(destination)
        print(json.dumps(report, ensure_ascii=False, indent=2), flush=True)
        print("Verified staging JSON only. Existing Komorebi map remains unchanged.", flush=True)
    finally:
        if stage.exists():
            shutil.rmtree(stage)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pbf", required=True, type=Path)
    parser.add_argument("--output-dir", required=True, type=Path)
    parser.add_argument("--tile", choices=("0_0", "-6_-4"), default="0_0")
    args = parser.parse_args()
    export(args.pbf, args.output_dir, tile=tuple(map(int, args.tile.split("_"))))


if __name__ == "__main__":
    main()
