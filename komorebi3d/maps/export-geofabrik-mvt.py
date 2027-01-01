#!/usr/bin/env python3
"""Experimental XYZ MVT exporter. Reads only a local OSM PBF; never publishes."""
import argparse
from collections import defaultdict, Counter
import hashlib
import json
import math
from pathlib import Path
import sqlite3
import tempfile
import time

import mapbox_vector_tile
import osmium
from pyproj import Transformer
from shapely import wkb, make_valid
from shapely.geometry import Point, LineString, box
from shapely.ops import transform, unary_union

Z, EXTENT = 15, 16384
N = 2**Z
HALF = math.pi * 6378137
STEP = 2 * HALF / N
PROJECT = Transformer.from_crs(4326, 3857, always_xy=True).transform
FACILITIES = ("shop", "amenity", "tourism", "office", "leisure", "healthcare")

def xyz(x, y):
    return (max(0, min(N-1, math.floor((x+HALF)/STEP))),
            max(0, min(N-1, math.floor((HALF-y)/STEP))))

def bounds(x, y):
    return (-HALF+x*STEP, HALF-(y+1)*STEP, -HALF+(x+1)*STEP, HALF-y*STEP)

def selection(mode, lat, lon, size):
    if mode == "all":
        return None
    if not (-85.05112878 <= lat <= 85.05112878 and -180 <= lon < 180):
        raise ValueError("Invalid Web Mercator center")
    if not 1 <= size <= 101 or size % 2 != 1:
        raise ValueError("grid_size must be an odd integer in 1..101")
    x, y = xyz(*PROJECT(lon, lat))
    r = size//2
    if min(x,y)<r or max(x,y)+r>=N:
        raise ValueError("Requested grid crosses XYZ world edge")
    return (x-r,y-r,x+r,y+r)

def layers(tags, kind):
    result = []
    if kind == "polygon" and ("building" in tags or "building:part" in tags):
        result.append("buildings")
    if kind != "point" and "highway" in tags:
        result.append("roads")
    if kind != "point" and "railway" in tags:
        result.append("railways")
    if any(k in tags for k in FACILITIES):
        result.append("facilities")
    if kind != "point" and (tags.get("natural") in ("water","grassland","wood","sand","beach")
            or "landuse" in tags or "waterway" in tags or tags.get("man_made")=="bridge"):
        result.append("surfaces")
    if kind == "point":
        for key,value,layer in (("highway","traffic_signals","traffic_signals"),
                                ("natural","tree","trees"),("highway","street_lamp","street_lamps"),
                                ("power","pole","poles"),("man_made","utility_pole","poles")):
            if tags.get(key)==value and layer not in result:
                result.append(layer)
    if kind == "line" and tags.get("natural")=="tree_row":
        result.append("tree_rows")
    if kind == "line" and tags.get("power") in ("line","minor_line"):
        result.append("power_lines")
    return result

def polygonal(tags):
    return tags.get("area")!="no" and (tags.get("area")=="yes" or
        any(k in tags for k in ("building","building:part","landuse",*FACILITIES)) or
        tags.get("natural") in ("water","grassland","wood","sand","beach") or
        tags.get("waterway")=="riverbank" or tags.get("man_made")=="bridge")

def dimension(g, kind):
    types = {"point":("Point","MultiPoint"),"line":("LineString","MultiLineString"),
             "polygon":("Polygon","MultiPolygon")}[kind]
    if g.is_empty:
        return None
    if g.geom_type in types:
        return g
    if g.geom_type == "GeometryCollection":
        pieces = [p for item in g.geoms if (p:=dimension(item,kind)) is not None]
        return unary_union(pieces) if pieces else None
    return None

class Store:
    def __init__(self, db, region):
        self.db, self.region = db, region
        self.counts = Counter()
        self.geographic_bounds = None
        if region is not None:
            a,b,c,d = region
            left,_,_,top = bounds(a,b)
            _,bottom,right,_ = bounds(c,d)
            inv = Transformer.from_crs(3857,4326,always_xy=True).transform
            west,south = inv(left,bottom)
            east,north = inv(right,top)
            # Conservative numerical margin; retain boundary-touching geometry.
            self.geographic_bounds = (west-1e-8,south-1e-8,east+1e-8,north+1e-8)
        db.execute("CREATE TABLE features(x INTEGER,y INTEGER,layer TEXT,props TEXT,geom BLOB)")
        db.execute("CREATE INDEX tile_idx ON features(x,y)")
    def outside_coordinates(self, coords):
        if self.geographic_bounds is None or not coords:
            return False
        west,south,east,north=self.geographic_bounds
        return (all(x<west for x,y in coords) or all(x>east for x,y in coords)
                or all(y<south for x,y in coords) or all(y>north for x,y in coords))
    def add(self, geom, tags, kind, osm_type, osm_id, version):
        names = layers(tags,kind)
        if not names:
            return
        if self.geographic_bounds is not None and not geom.is_empty:
            west,south,east,north = self.geographic_bounds
            x0,y0,x1,y1 = geom.bounds
            if all(math.isfinite(v) for v in (x0,y0,x1,y1)) and (
                    x1<west or x0>east or y1<south or y0>north):
                self.counts["outside_region"] += 1
                return
        geom = transform(PROJECT,geom)
        if not geom.is_valid:
            geom = make_valid(geom)
        geom = dimension(geom,kind)
        if geom is None or geom.is_empty:
            self.counts["invalid_geometry"] += 1
            return
        minx,miny,maxx,maxy = geom.bounds
        x0,y0 = xyz(minx,maxy)
        x1,y1 = xyz(maxx,miny)
        if self.region:
            a,b,c,d = self.region
            x0,y0,x1,y1 = max(a,x0),max(b,y0),min(c,x1),min(d,y1)
        props = json.dumps({**tags,"osm_type":osm_type,"osm_id":str(osm_id),
                            "osm_version":version},ensure_ascii=False,separators=(",",":"))
        for x in range(x0,x1+1):
            for y in range(y0,y1+1):
                tile = box(*bounds(x,y))
                clipped = dimension(geom.intersection(tile),kind)
                if clipped is None or clipped.is_empty:
                    continue
                for layer in names:
                    # Whole building footprints in every intersecting tile.
                    # Consumers must deduplicate by (osm_type,osm_id).
                    g = geom if layer=="buildings" else clipped
                    self.db.execute("INSERT INTO features VALUES(?,?,?,?,?)",
                                    (x,y,layer,props,g.wkb))
                    self.counts[layer] += 1
    def write(self, out):
        tiles = []
        for x,y in self.db.execute("SELECT DISTINCT x,y FROM features ORDER BY x,y"):
            grouped = defaultdict(list)
            for layer,props,geom in self.db.execute(
                    "SELECT layer,props,geom FROM features WHERE x=? AND y=? ORDER BY rowid",(x,y)):
                grouped[layer].append({"geometry":wkb.loads(geom),"properties":json.loads(props)})
            payload = mapbox_vector_tile.encode(
                [{"name":name,"features":features} for name,features in sorted(grouped.items())],
                default_options={"quantize_bounds":bounds(x,y),"extents":EXTENT})
            decoded = mapbox_vector_tile.decode(payload)
            if not decoded or any(v["extent"]!=EXTENT or v["version"]!=2 for v in decoded.values()):
                raise ValueError(f"Invalid MVT {x}/{y}")
            path = out / str(Z) / str(x) / f"{y}.mvt"
            path.parent.mkdir(parents=True,exist_ok=True)
            path.write_bytes(payload)
            tiles.append({"x":x,"y":y,"bytes":len(payload),
                          "features":sum(len(v["features"]) for v in decoded.values())})
        return tiles

def tile_building_editing_groups(db, groups):
    """Map complete building groups to every tile containing their footprint."""
    for x, y in db.execute("SELECT DISTINCT x,y FROM features ORDER BY x,y"):
        keys = db.execute(
            "SELECT DISTINCT json_extract(props,'$.osm_type'),json_extract(props,'$.osm_id') "
            "FROM features WHERE x=? AND y=? AND layer='buildings' ORDER BY 1,2", (x,y))
        yield (x,y), {key: groups[key] for kind, osm_id in keys
                      if (key := f"{kind}/{osm_id}") in groups}

def materialize_building_editing_group(key, children, records):
    """Build an exact parent/tenant bundle; reject missing dependencies.

    records maps type/id to original PBF records, not MVT features.
    """
    metadata = {child['key']: child['outsideFootprint'] for child in children if isinstance(child,dict)}
    children = [child['key'] if isinstance(child,dict) else child for child in children]
    required = {}
    def include(identity):
        if identity in required:
            return
        record = records[identity]
        if f"{record['type']}/{record['id']}" != identity:
            raise ValueError(f"Original identity mismatch: {identity}")
        required[identity] = record
        if record["type"] == "way":
            for ref in record["nodes"]:
                include(f"node/{ref}")
        elif record["type"] == "relation":
            for member in record["members"]:
                include(f"{member['type']}/{member['ref']}")
    include(key)
    for child in children:
        include(child)
    roots = {key, *children}
    return {**({"tenant_metadata": {child: {"outsideFootprint": value} for child,value in sorted(metadata.items()) if child != key}} if metadata else {}),
            "building": required[key],
            "tenants": [required[child] for child in sorted(set(children)) if child != key],
            "dependencies": {identity: required[identity] for identity in sorted(required)
                             if identity not in roots}}

def read_building_editing_records(pbf, identities):
    """Read exact originals and their transitive dependencies from local PBF.

    PBF order is nodes, ways, relations, so dependencies discovered late
    require another pass. Only requested identities are retained.
    """
    wanted = set(identities)
    records = {}
    class Reader(osmium.SimpleHandler):
        def save(self, kind, obj, extra):
            key = f"{kind}/{obj.id}"
            if key not in wanted or key in records:
                return
            record = dict(type=kind,id=obj.id,version=obj.version,
                          visible=bool(obj.visible),tags=dict(obj.tags),**extra())
            records[key] = record
            if kind == "way":
                wanted.update(f"node/{ref}" for ref in record["nodes"])
            elif kind == "relation":
                wanted.update(f"{m['type']}/{m['ref']}" for m in record["members"])
        def node(self,n):
            self.save("node",n,lambda:dict(lat=n.location.lat,lon=n.location.lon))
        def way(self,w):
            self.save("way",w,lambda:dict(nodes=[n.ref for n in w.nodes],
                geometry=[dict(lat=n.lat,lon=n.lon) for n in w.nodes]))
        def relation(self,r):
            self.save("relation",r,lambda:dict(members=[
                dict(type={"n":"node","w":"way","r":"relation"}[m.type],ref=m.ref,role=m.role)
                for m in r.members]))
    while wanted.difference(records):
        previous = len(records)
        Reader().apply_file(str(pbf),locations=True)
        if len(records) == previous:
            raise ValueError(f"Missing exact OSM originals: {sorted(wanted.difference(records))[:10]}")
    return records

def assemble_tile_editing_bundles(pbf, db, groups):
    """Package precomputed ownership without making ownership decisions.

    The production caller must supply the shared World tenant directory
    result as building identity -> tenant identities.
    """
    identities = set()
    for _, tile_groups in tile_building_editing_groups(db, groups):
        for key, children in tile_groups.items():
            identities.add(key)
            identities.update(child['key'] if isinstance(child,dict) else child for child in children)
    records = read_building_editing_records(pbf, identities)
    # Materialize only the current tile; exact records remain shared across tiles.
    # Avoid retaining every expanded dependency dictionary for the entire region.
    for tile, tile_groups in tile_building_editing_groups(db, groups):
        yield tile, {key: materialize_building_editing_group(key, children, records)
                     for key, children in tile_groups.items()}

def encode_tile_editing_bundles(x, y, digest, bundles):
    """Prototype indexed binary container with independently compressed records.

    Header: magic, XYZ, PBF SHA256, index length (big endian).
    Index: UTF-8 identity -> [offset relative to data start, byte length].
    Each record is UTF-8 JSON compressed independently with zlib.
    """
    import struct
    import zlib
    index, blocks, offset = {}, [], 0
    for key, bundle in sorted(bundles.items()):
        block = zlib.compress(json.dumps(bundle,ensure_ascii=False,
            separators=(",",":"),sort_keys=True).encode("utf-8"))
        index[key] = [offset,len(block)]
        blocks.append(block)
        offset += len(block)
    encoded = json.dumps(index,separators=(",",":"),sort_keys=True).encode("utf-8")
    return struct.pack(">4sBII32sI",b"KED1",Z,x,y,bytes.fromhex(digest),len(encoded)) + encoded + b"".join(blocks)

def decode_tile_editing_bundle(payload, x, y, digest, key):
    """Reference decoder for format tests; reject mismatched provenance."""
    import struct
    import zlib
    fmt = ">4sBII32sI"
    size = struct.calcsize(fmt)
    magic,z,tx,ty,sha,length = struct.unpack_from(fmt,payload)
    if (magic,z,tx,ty,sha) != (b"KED1",Z,x,y,bytes.fromhex(digest)):
        raise ValueError("Editing tile identity mismatch")
    start = size+length
    if start > len(payload):
        raise ValueError("Truncated editing index")
    index = json.loads(payload[size:start])
    offset,count = index[key]
    if offset < 0 or count <= 0 or start+offset+count > len(payload):
        raise ValueError("Invalid editing block bounds")
    bundle = json.loads(zlib.decompress(payload[start+offset:start+offset+count]))
    building = bundle["building"]
    if f"{building['type']}/{building['id']}" != key:
        raise ValueError("Editing building identity mismatch")
    return bundle

def shared_editing_groups(pbf, db, *, include_metadata=False, prune=True):
    """Use the existing World directory matcher, with exact PBF coordinates."""
    import subprocess
    # Retain competing owners by exact projected bounding-box overlap,
    # not by a fixed geographic halo around the requested tiles.
    extent = db.execute("SELECT MIN(x),MIN(y),MAX(x),MAX(y) FROM features").fetchone()
    if extent[0] is None:
        return {}
    left,_,_,top = bounds(extent[0],extent[1])
    _,bottom,right,_ = bounds(extent[2],extent[3])
    def facility(tags):
        return any(tags.get(k) for k in FACILITIES) or bool((tags.get('brand') or tags.get('brand:wikidata')) and (tags.get('name') or tags.get('name:ja')))

    # Use the center of the exported extent, independent of insertion order.
    lon,lat = Transformer.from_crs(3857,4326,always_xy=True).transform(
        (left+right)/2,(bottom+top)/2)
    # Match the World chart: WGS84 ECEF projected onto east/south
    # tangent axes, rather than an azimuthal distance projection.
    ecef = Transformer.from_crs(4979,4978,always_xy=True).transform
    origin = ecef(lon,lat,0)
    phi,lam = math.radians(lat),math.radians(lon)
    east = (-math.sin(lam),math.cos(lam),0)
    south = (math.sin(phi)*math.cos(lam),math.sin(phi)*math.sin(lam),-math.cos(phi))
    def xy(p):
        delta = [v-o for v,o in zip(ecef(p["lon"],p["lat"],0),origin)]
        return [sum(v*a for v,a in zip(delta,axis)) for axis in (east,south)]
    rendered_keys = []
    for kind, osm_id in db.execute(
        "SELECT DISTINCT json_extract(props,'$.osm_type'),json_extract(props,'$.osm_id') "
        "FROM features WHERE layer='buildings'"):
        key = f"{kind}/{osm_id}"
        rendered_keys.append(key)
    if not rendered_keys:
        return {}
    # Stage candidates on disk, then send only relevant roots, facilities and
    # competing footprints to the shared matcher in original PBF order.
    db.execute('CREATE TEMP TABLE ownership_candidates (id INTEGER PRIMARY KEY, root INTEGER, building INTEGER, facility INTEGER)')
    db.execute('CREATE VIRTUAL TABLE temp.ownership_bounds USING rtree(id,minx,maxx,minz,maxz)')
    roots=set(rendered_keys)
    scanned=0
    # Force the small selected/root set to drive spatial lookups, rather than
    # allowing SQLite to start with every candidate in the regional index.
    db.execute("CREATE INDEX temp.ownership_root_idx ON ownership_candidates(root)")
    with tempfile.TemporaryFile(mode="w+",encoding="utf-8") as ownership_input, tempfile.TemporaryFile(mode="w+",encoding="utf-8") as positions:
        count,half_size=0,1
        ownership_input.write('{"elements":[')
        def project(e):
            if e["type"]=="node":
                p=xy(e)
            else:
                # Transform all vertices in one native PROJ call rather than
                # crossing the Python/native boundary for each vertex.
                geometry=e["geometry"]
                if not geometry:
                    return
                xs,ys,zs=ecef([v["lon"] for v in geometry],[v["lat"] for v in geometry],[0.0]*len(geometry))
                p=[[sum(v*a for v,a in zip(delta,axis)) for axis in (east,south)]
                   for delta in ((x-origin[0],y-origin[1],z-origin[2]) for x,y,z in zip(xs,ys,zs))]
            return p
        def save(e):
            nonlocal scanned,half_size,count,replay
            if not (e["type"]=="node" or e["geometry"]):
                return
            if replay:
                scanned+=1
                if selected is not None and scanned not in selected:
                    return
                p=project(e)
                if count:
                    ownership_input.write(",")
                    positions.write(",")
                json.dump(e,ownership_input,separators=(",",":"))
                json.dump(p,positions,separators=(",",":"))
                count+=1
                return
            p=project(e)
            points=[p] if e["type"]=="node" else p
            if not points:
                return
            minx,maxx=min(v[0] for v in points),max(v[0] for v in points)
            minz,maxz=min(v[1] for v in points),max(v[1] for v in points)
            half_size=max(half_size,abs(minx),abs(maxx),abs(minz),abs(maxz))
            tags=e["tags"]
            building=e["type"]=="way" and bool(tags.get("building")) and tags["building"]!="no"
            root=f'{e["type"]}/{e["id"]}' in roots
            scanned+=1
            db.execute("INSERT INTO ownership_candidates VALUES (?,?,?,?)",
                (scanned,root,building,facility(tags)))
            db.execute("INSERT INTO ownership_bounds VALUES (?,?,?,?,?)",(scanned,minx,maxx,minz,maxz))
        class Reader(osmium.SimpleHandler):
            def node(self,n):
                tags = dict(n.tags)
                if facility(tags) and n.location.valid():
                    save(dict(type="node",id=n.id,version=n.version,
                        tags=tags,lat=n.location.lat,lon=n.location.lon))
            def way(self,w):
                tags = dict(w.tags)
                if not (facility(tags) or (tags.get('building') and tags['building'] != 'no')) or not w.is_closed() or not all(n.location.valid() for n in w.nodes):
                    return
                save(dict(type="way",id=w.id,version=w.version,tags=tags,
                    geometry=[dict(lat=n.location.lat,lon=n.location.lon) for n in w.nodes]))
        replay=False
        selected=None
        print("Collecting ownership candidates from PBF",flush=True)
        Reader().apply_file(str(pbf),locations=True)
        print(f"Ownership candidates indexed: {scanned:,}",flush=True)
        db.execute("CREATE TEMP TABLE ownership_selected (id INTEGER PRIMARY KEY)")
        db.execute("INSERT INTO ownership_selected SELECT id FROM ownership_candidates WHERE root=1")
        # A facility can belong to a target only if its bounds overlap the
        # target bounds expanded by the shared 1m outside tolerance.
        db.execute("""INSERT OR IGNORE INTO ownership_selected
            SELECT f.id FROM ownership_candidates c CROSS JOIN ownership_bounds b ON b.id=c.id
            CROSS JOIN ownership_bounds f ON f.minx<=b.maxx+1.000001 AND f.maxx>=b.minx-1.000001
                AND f.minz<=b.maxz+1.000001 AND f.maxz>=b.minz-1.000001
            CROSS JOIN ownership_candidates fc ON fc.id=f.id
            WHERE c.root=1 AND fc.facility=1""")
        # Competing buildings may be far from the requested tile, e.g. at
        # another vertex of a long facility way. Keep all such candidates.
        db.execute("CREATE TEMP TABLE ownership_facilities AS SELECT s.id FROM ownership_selected s JOIN ownership_candidates c ON c.id=s.id WHERE c.facility=1")
        db.execute("""INSERT OR IGNORE INTO ownership_selected
            SELECT b.id FROM ownership_facilities s CROSS JOIN ownership_bounds f ON f.id=s.id
            CROSS JOIN ownership_bounds b ON b.minx<=f.maxx+1.000001 AND b.maxx>=f.minx-1.000001
                AND b.minz<=f.maxz+1.000001 AND b.maxz>=f.minz-1.000001
            CROSS JOIN ownership_candidates c ON c.id=b.id WHERE c.building=1""")
        total=scanned
        selected={row[0] for row in db.execute("SELECT id FROM ownership_selected")} if prune else None
        print(f"Ownership candidates selected: {len(selected) if prune else total:,} / {total:,}",flush=True)
        # Replay the same local PBF in source order. Only selected candidates
        # are projected again and serialized; no regional geometry payload
        # needs to be stored on disk.
        replay=True
        scanned=0
        print("Reading selected ownership candidates from local PBF",flush=True)
        Reader().apply_file(str(pbf),locations=True)
        if scanned!=total or count!=(len(selected) if prune else total):
            raise ValueError("Ownership candidate replay mismatch")
        for table in ("ownership_facilities","ownership_selected","ownership_bounds","ownership_candidates"):
            db.execute("DROP TABLE "+table)
        ownership_input.write('],"positions":[')
        positions.seek(0)
        import shutil
        shutil.copyfileobj(positions,ownership_input,length=1024*1024)
        ownership_input.write('],"halfSize":'+json.dumps(half_size+1)
                              +',"includeMetadata":'+json.dumps(include_metadata)
                              +',"rootKeys":'+json.dumps(rendered_keys,separators=(",",":"))+'}')
        ownership_input.seek(0)
        print("Running shared World ownership matcher",flush=True)
        result = subprocess.run(["node","--experimental-default-type=module",
            str(Path(__file__).with_name("building-editing-ownership.mjs"))],
            stdin=ownership_input,text=True,stdout=subprocess.PIPE,check=True)
    groups = json.loads(result.stdout)
    print(f"Ownership matcher completed: {len(groups):,} groups",flush=True)
    # The shared directory currently assigns tenants only to building ways.
    # Every rendered building identity still needs its exact original,
    # including relations and building parts with no directory entry.
    for key in rendered_keys:
        groups.setdefault(key, [])
    # Retain only rendered roots after the full shared ownership decision.
    return {key: groups[key] for key in rendered_keys}

def write_binary_editing_tiles(out, tiles, digest, tile_bundles):
    """Stage the new format separately; do not replace published JSON yet."""
    inventory = {(tile["x"],tile["y"]): tile for tile in tiles}
    seen = set()
    for (x,y), bundles in tile_bundles:
        if (x,y) not in inventory or (x,y) in seen:
            raise ValueError(f"Unexpected editing tile {x}/{y}")
        seen.add((x,y))
        payload = encode_tile_editing_bundles(x,y,digest,bundles)
        path = out/"editing-binary"/str(Z)/str(x)/f"{y}.bin"
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_bytes(payload)
        inventory[(x,y)]["editing_binary"] = {
            "bytes":len(payload),"sha256":hashlib.sha256(payload).hexdigest(),
            "buildings":len(bundles)}
    if seen != set(inventory):
        raise ValueError("Missing binary editing tiles")

def write_editing_sources(pbf, out, db, tiles, digest):
    """Exact OSM records selected by MVT identity, never decoded geometry."""
    db.execute("CREATE TABLE editing_keys(x INTEGER,y INTEGER,kind TEXT,id INTEGER,PRIMARY KEY(x,y,kind,id))")
    db.execute("INSERT OR IGNORE INTO editing_keys SELECT x,y,json_extract(props,'$.osm_type'),CAST(json_extract(props,'$.osm_id') AS INTEGER) FROM features")
    db.execute("CREATE INDEX editing_identity ON editing_keys(kind,id)")
    db.execute("CREATE TABLE editing_records(kind TEXT,id INTEGER,record TEXT,PRIMARY KEY(kind,id))")
    class Originals(osmium.SimpleHandler):
        def save(self, kind, obj, extra):
            if not db.execute("SELECT 1 FROM editing_keys WHERE kind=? AND id=? LIMIT 1",(kind,obj.id)).fetchone():
                return
            record = dict(type=kind,id=obj.id,version=obj.version,visible=bool(obj.visible),tags=dict(obj.tags),**extra())
            db.execute("INSERT INTO editing_records VALUES(?,?,?)",(kind,obj.id,json.dumps(record,ensure_ascii=False,separators=(",",":"))))
        def node(self,n):
            self.save("node",n,lambda:dict(lat=n.location.lat,lon=n.location.lon))
        def way(self,w):
            self.save("way",w,lambda:dict(nodes=[n.ref for n in w.nodes],geometry=[dict(lat=n.lat,lon=n.lon) for n in w.nodes]))
        def relation(self,r):
            self.save("relation",r,lambda:dict(members=[dict(type={"n":"node","w":"way","r":"relation"}[m.type],ref=m.ref,role=m.role) for m in r.members]))
    Originals().apply_file(str(pbf),locations=True)
    missing = db.execute("SELECT COUNT(*) FROM editing_keys k LEFT JOIN editing_records r USING(kind,id) WHERE r.id IS NULL").fetchone()[0]
    if missing:
        raise ValueError(f"Missing exact OSM originals: {missing}")
    for tile in tiles:
        x,y=tile["x"],tile["y"]
        records=[json.loads(row[0]) for row in db.execute("SELECT r.record FROM editing_keys k JOIN editing_records r USING(kind,id) WHERE k.x=? AND k.y=? ORDER BY k.kind,k.id",(x,y))]
        payload=(json.dumps(dict(schemaVersion=1,source="OpenStreetMap contributors",pbf_sha256=digest,z=Z,x=x,y=y,elements=records),ensure_ascii=False,separators=(",",":"))+"\n").encode("utf-8")
        path=out/"editing"/str(Z)/str(x)/f"{y}.json"
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_bytes(payload)
        tile["editing"]={"bytes":len(payload),"sha256":hashlib.sha256(payload).hexdigest(),"elements":len(records)}

def export(pbf,out,region,*,binary_editing=False,display_only=False,editing_only=False):
    if sum((binary_editing,display_only,editing_only)) > 1:
        raise ValueError('Conflicting export modes')
    if out.exists():
        raise FileExistsError(out)
    started = time.monotonic()
    factory = osmium.geom.WKBFactory()
    with tempfile.TemporaryDirectory() as tmp, sqlite3.connect(Path(tmp)/"tiles.sqlite") as db:
        store = Store(db,region)
        class Handler(osmium.SimpleHandler):
            def node(self,n):
                tags = dict(n.tags)
                if n.location.valid() and layers(tags,"point"):
                    coords=[(n.location.lon,n.location.lat)]
                    if store.outside_coordinates(coords):
                        store.counts["outside_region"] += 1
                        return
                    store.add(Point(*coords[0]),tags,"point","node",n.id,n.version)
            def way(self,w):
                tags = dict(w.tags)
                if not layers(tags,"line") or (w.is_closed() and polygonal(tags)):
                    return
                try:
                    coords = [(n.lon,n.lat) for n in w.nodes]
                except osmium.InvalidLocationError:
                    store.counts["missing_way_nodes"] += 1
                    return
                if len(coords)>=2:
                    if store.outside_coordinates(coords):
                        store.counts["outside_region"] += 1
                        return
                    store.add(LineString(coords),tags,"line","way",w.id,w.version)
            def area(self,a):
                tags = dict(a.tags)
                if not layers(tags,"polygon") or (a.from_way() and not polygonal(tags)):
                    return
                try:
                    if store.geographic_bounds is not None:
                        # All outer rings must be outside on the same side.
                        # Holes cannot extend the valid polygon envelope.
                        coords=[(n.lon,n.lat) for ring in a.outer_rings() for n in ring]
                        if store.outside_coordinates(coords):
                            store.counts["outside_region"] += 1
                            return
                    geom = wkb.loads(factory.create_multipolygon(a),hex=True)
                except (RuntimeError,ValueError):
                    store.counts["area_errors"] += 1
                    return
                store.add(geom,tags,"polygon","way" if a.from_way() else "relation",
                          a.orig_id(),a.version)
        print('Collecting display geometry from PBF',flush=True)
        Handler().apply_file(str(pbf),locations=True)
        db.commit()
        print('Writing display tiles',flush=True)
        out.mkdir(parents=True)
        tiles = ([dict(x=x,y=y) for x,y in db.execute('SELECT DISTINCT x,y FROM features ORDER BY x,y')]
                 if editing_only else store.write(out))
        if not tiles:
            raise ValueError("No matching OSM features in requested region")
        # Partial mode explicitly accounts for empty tiles without creating fake features.
        present = {(t["x"],t["y"]) for t in tiles}
        empty = [] if region is None else [[x,y] for x in range(region[0],region[2]+1)
            for y in range(region[1],region[3]+1) if (x,y) not in present]
        with pbf.open("rb") as stream:
            digest = hashlib.file_digest(stream,"sha256").hexdigest()
        editing_started = time.monotonic()
        if binary_editing or editing_only:
            print('Matching editing ownership',flush=True)
            groups = shared_editing_groups(pbf,db,include_metadata=True)
            print('Reading exact originals and writing editing tiles',flush=True)
            write_binary_editing_tiles(out,tiles,digest,
                assemble_tile_editing_bundles(pbf,db,groups))
        elif not display_only:
            write_editing_sources(pbf,out,db,tiles,digest)
        editing_seconds = round(time.monotonic()-editing_started,2)
        report = {"format":"MVT 2.1","zoom":Z,"extent":EXTENT,"scheme":"xyz",
                  "source":"OpenStreetMap contributors","license":"ODbL-1.0",
                  "pbf":pbf.name,"pbf_sha256":digest,"region":region,"tiles":tiles,
                  "empty_tiles":empty,"counts":dict(store.counts),
                  "elapsed_seconds":round(time.monotonic()-started,2)}
        if editing_only:
            report["format"] = "KED1"
        if binary_editing or editing_only:
            report["editing_binary_format"] = "KED1"
            report["editing_metrics"] = {"seconds":editing_seconds,
                "total_bytes":sum(t["editing_binary"]["bytes"] for t in tiles),
                "max_tile_bytes":max(t["editing_binary"]["bytes"] for t in tiles),
                "building_entries":sum(t["editing_binary"]["buildings"] for t in tiles)}
            print("Binary editing metrics: "+json.dumps(report["editing_metrics"]),flush=True)
        (out/"manifest.json").write_text(json.dumps(report,ensure_ascii=False)+"\n")
        print(f"Generated {len(tiles)} nonempty tiles, {len(empty)} empty, "
              f"{sum(t['editing_binary']['bytes'] if editing_only else t['bytes'] for t in tiles):,} bytes",flush=True)

def self_test():
    from shapely.geometry import Polygon
    records = {"way/1": dict(type="way",id=1,version=7,nodes=[1,2,1]),
               "node/1": dict(type="node",id=1,version=2,lat=35.1,lon=139.1),
               "node/2": dict(type="node",id=2,version=3,lat=35.2,lon=139.2),
               "node/3": dict(type="node",id=3,version=4,tags={"shop":"yes"}),
               "relation/1": dict(type="relation",id=1,version=1,members=[
                   dict(type="way",ref=1,role="outer")])}
    bundle = materialize_building_editing_group("relation/1", ["node/3"], records)
    assert bundle["building"] == records["relation/1"]
    assert bundle["tenants"] == [records["node/3"]]
    assert bundle["dependencies"] == {k: records[k] for k in ("way/1","node/1","node/2")}
    try:
        materialize_building_editing_group("way/1", [], {"way/1": records["way/1"]})
    except KeyError:
        pass
    else:
        raise AssertionError("Missing original dependency accepted")
    assert xyz(0,0)==(N//2,N//2)
    region=selection("partial",35.78444,139.90061,5)
    assert region[2]-region[0]==region[3]-region[1]==4
    with tempfile.TemporaryDirectory() as tmp, sqlite3.connect(":memory:") as db:
        x,y=xyz(*PROJECT(139.90061,35.78444))
        store=Store(db,(x,y,x+1,y))
        inv=Transformer.from_crs(3857,4326,always_xy=True).transform
        _,bottom,right,top=bounds(x,y)
        mid=(bottom+top)/2
        store.add(transform(inv,LineString([(right-20,mid),(right+20,mid)])),
                  {"highway":"residential"},"line","way",123,1)
        store.add(transform(inv,Polygon([(right-10,mid-10),(right+10,mid-10),
                  (right+10,mid+10),(right-10,mid+10)])),
                  {"building":"yes"},"polygon","way",456,1)
        store.add(Point(140.5,36.5),{"shop":"yes"},"point","node",999,1)
        assert store.counts["outside_region"]==1
        assert store.outside_coordinates([(140.5,36.5),(140.6,36.6)])
        assert not store.outside_coordinates([inv(right-20,mid),inv(right+20,mid)])
        assert not db.execute("SELECT 1 FROM features WHERE json_extract(props,'$.osm_id')='999'").fetchone()
        tiles=store.write(Path(tmp))
        assert len(tiles)==2
        # A boundary building carries the same complete tenant group in both
        # tiles, regardless of which side contains each individual tenant.
        groups = {"way/456": ["node/101", "node/102"]}
        indexed = dict(tile_building_editing_groups(db, groups))
        assert indexed == {(x,y): groups, (x+1,y): groups}
        for t in tiles:
            decoded=mapbox_vector_tile.decode((Path(tmp)/str(Z)/str(t["x"])/f'{t["y"]}.mvt').read_bytes())
            assert decoded["roads"]["features"][0]["properties"]["osm_id"]=="123"
            assert decoded["buildings"]["features"][0]["properties"]["osm_id"]=="456"
    # Exercise the actual PBF reader, not reconstructed MVT coordinates.
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        pbf=root/"fixture.osm.pbf"
        writer=osmium.SimpleWriter(str(pbf))
        coords=[(139.9006123,35.7844123),(139.9007123,35.7844123),
                (139.9007123,35.7845123),(139.9006123,35.7845123)]
        for i,(lon,lat) in enumerate(coords,1):
            writer.add_node(osmium.osm.mutable.Node(id=i,version=1,visible=True,location=(lon,lat)))
        writer.add_node(osmium.osm.mutable.Node(id=5,version=2,visible=True,location=(139.90065,35.78445),tags={"shop":"yes","name":"Fixture shop"}))
        writer.add_node(osmium.osm.mutable.Node(id=6,version=1,visible=True,location=(140.5,36.5),tags={"shop":"yes","name":"Distant shop"}))
        writer.add_way(osmium.osm.mutable.Way(id=123,version=7,visible=True,
                       nodes=[1,2,3,4,1],tags={"building":"yes","name":"Exact original"}))
        writer.close()
        originals = read_building_editing_records(pbf, ["way/123"])
        bundle = materialize_building_editing_group("way/123", [], originals)
        assert bundle["building"]["version"] == 7
        assert set(bundle["dependencies"]) == {f"node/{i}" for i in range(1,5)}
        for i,(lon,lat) in enumerate(coords,1):
            node = bundle["dependencies"][f"node/{i}"]
            assert node["lat"] == lat and node["lon"] == lon and node["version"] == 1
        out=root/"export"
        export(pbf,out,selection("partial",35.78444,139.90061,1))
        manifest=json.loads((out/"manifest.json").read_text())
        with sqlite3.connect(":memory:") as db:
            store = Store(db,selection("partial",35.78444,139.90061,1))
            store.add(box(139.9006123,35.7844123,139.9007123,35.7845123),
                      {"building":"yes"},"polygon","way",123,7)
            assert shared_editing_groups(pbf,db)=={"way/123":["node/5"]}
            assert shared_editing_groups(pbf,db,include_metadata=True)=={"way/123":[{"key":"node/5","outsideFootprint":False}]}
            assert shared_editing_groups(pbf,db,include_metadata=True)==shared_editing_groups(pbf,db,include_metadata=True,prune=False)
            store.add(box(139.9006123,35.7844123,139.9007123,35.7845123),
                      {"building:part":"yes"},"polygon","way",124,1)
            store.add(box(139.9006123,35.7844123,139.9007123,35.7845123),
                      {"building":"yes"},"polygon","relation",125,1)
            assert shared_editing_groups(pbf,db)=={
                "way/123":["node/5"],"way/124":[],"relation/125":[]}
            # Ownership must not depend on feature insertion order.
            expected = shared_editing_groups(pbf,db)
            rows = db.execute("SELECT x,y,layer,props,geom FROM features ORDER BY rowid DESC").fetchall()
            db.execute("DELETE FROM features")
            db.executemany("INSERT INTO features(x,y,layer,props,geom) VALUES(?,?,?,?,?)",rows)
            assert shared_editing_groups(pbf,db)==expected


        # Exercise the complete ownership -> PBF -> tile bundle join,
        # including a tenant and the same building in two adjacent tiles.
        with sqlite3.connect(":memory:") as db:
            x,y=xyz(*PROJECT(139.90061,35.78444))
            store=Store(db,(x,y,x+1,y))
            inv=Transformer.from_crs(3857,4326,always_xy=True).transform
            _,bottom,right,top=bounds(x,y)
            mid=(bottom+top)/2
            store.add(transform(inv,box(right-10,mid-10,right+10,mid+10)),
                      {"building":"yes"},"polygon","way",123,7)
            result=dict(assemble_tile_editing_bundles(pbf,db,
                {"way/123":["node/5"]}))
            assert set(result)=={(x,y),(x+1,y)}
            assert result[(x,y)]==result[(x+1,y)]
            exact=result[(x,y)]["way/123"]
            assert exact["building"]["version"]==7
            assert exact["tenants"][0]["id"]==5
            assert exact["tenants"][0]["tags"]=={"shop":"yes","name":"Fixture shop"}
            digest = manifest["pbf_sha256"]
            binary_tiles = [{"x":tx,"y":ty} for tx,ty in result]
            binary_out = root/"binary-test"
            write_binary_editing_tiles(binary_out,binary_tiles,digest,result.items())
            for tile in binary_tiles:
                tx,ty = tile["x"],tile["y"]
                payload = (binary_out/"editing-binary"/str(Z)/str(tx)/f"{ty}.bin").read_bytes()
                assert tile["editing_binary"] == {"bytes":len(payload),
                    "sha256":hashlib.sha256(payload).hexdigest(),"buildings":1}
                assert decode_tile_editing_bundle(payload,tx,ty,digest,"way/123")==exact

            for (tx,ty), bundles in result.items():
                payload = encode_tile_editing_bundles(tx,ty,digest,bundles)
                assert decode_tile_editing_bundle(payload,tx,ty,digest,"way/123")==exact
                try:
                    decode_tile_editing_bundle(payload,tx+1,ty,digest,"way/123")
                except ValueError:
                    pass
                else:
                    raise AssertionError("Wrong editing tile accepted")

            assert set(exact["dependencies"])=={f"node/{i}" for i in range(1,5)}
        binary_export = root/"binary-export"
        export(pbf,binary_export,selection("partial",35.78444,139.90061,1),binary_editing=True)
        binary_manifest = json.loads((binary_export/"manifest.json").read_text())
        assert binary_manifest["editing_binary_format"]=="KED1"
        assert not (binary_export/"editing").exists()
        bt = binary_manifest["tiles"][0]
        payload = (binary_export/"editing-binary"/str(Z)/str(bt["x"])/f'{bt["y"]}.bin').read_bytes()
        assert hashlib.sha256(payload).hexdigest()==bt["editing_binary"]["sha256"]
        actual = decode_tile_editing_bundle(payload,bt["x"],bt["y"],binary_manifest["pbf_sha256"],"way/123")
        assert actual["building"]==originals["way/123"]
        assert [e["id"] for e in actual["tenants"]]==[5]
        assert actual["tenant_metadata"]=={"node/5":{"outsideFootprint":False}}
        assert "node/6" not in actual["dependencies"]
        # Exercise the actual publication entry point against generated bytes.
        import subprocess
        binary_manifest["pbf_run_id"]="1"
        (binary_export/"manifest.json").write_text(json.dumps(binary_manifest))
        (binary_export/"SOURCE.txt").write_text("Downloaded at (UTC): 2026-12-30T00:00:00+00:00\n")
        published=root/"published"
        subprocess.run([__import__("sys").executable,
            str(Path(__file__).with_name("prepare-mvt-publication.py")),
            "--source",str(binary_export),"--output",str(published),"--run-id","2"],check=True)
        published_manifest=json.loads((published/"manifest.json").read_text())
        assert published_manifest["editing_binary_template"]=="editing-binary/15/{x}/{y}.bin"
        assert (published/"editing-binary"/str(Z)/str(bt["x"])/f'{bt["y"]}.bin').read_bytes()==payload

        assert len(manifest["tiles"])==1
        tile=manifest["tiles"][0]
        payload=(out/"editing"/str(Z)/str(tile["x"])/f'{tile["y"]}.json').read_bytes()
        assert hashlib.sha256(payload).hexdigest()==tile["editing"]["sha256"]
        doc=json.loads(payload)
        assert doc["pbf_sha256"]==manifest["pbf_sha256"]
        record=next(e for e in doc["elements"] if e["type"]=="way" and e["id"]==123)
        assert record["version"]==7 and record["visible"] is True
        assert record["nodes"]==[1,2,3,4,1]
        assert record["tags"]=={"building":"yes","name":"Exact original"}
        assert record["geometry"]==[dict(lat=lat,lon=lon) for lon,lat in coords+[coords[0]]]
    # A long facility way touches a target building and a smaller competing
    # building outside the requested tile. Pruning must retain the competitor.
    with tempfile.TemporaryDirectory() as tmp, sqlite3.connect(":memory:") as db:
        x,y=xyz(*PROJECT(139.90061,35.78444))
        _,bottom,right,top=bounds(x,y)
        mid=(bottom+top)/2
        inv=Transformer.from_crs(3857,4326,always_xy=True).transform
        pbf=Path(tmp)/"competition.osm.pbf"
        writer=osmium.SimpleWriter(str(pbf))
        polygons=[
            [(right-40,mid-20),(right-10,mid-20),(right-10,mid+20),(right-40,mid+20)],
            [(right+6000,mid-5),(right+6010,mid-5),(right+6010,mid+5),(right+6000,mid+5)],
            [(right-25,mid),(right+6005,mid),(right+6005,mid+2),(right-25,mid+2)],
        ]
        for i,(px,py) in enumerate([p for poly in polygons for p in poly],1):
            writer.add_node(osmium.osm.mutable.Node(id=i,version=1,visible=True,location=inv(px,py)))
        for i,tags in enumerate([{"building":"yes"},{"building":"yes"},{"shop":"yes","name":"Long facility"}]):
            ids=list(range(i*4+1,i*4+5))
            writer.add_way(osmium.osm.mutable.Way(id=100+i,version=1,visible=True,nodes=ids+[ids[0]],tags=tags))
        writer.close()
        store=Store(db,(x,y,x,y))
        store.add(transform(inv,Polygon(polygons[0])),{"building":"yes"},"polygon","way",100,1)
        assert shared_editing_groups(pbf,db,prune=False)=={"way/100":[]}
        assert shared_editing_groups(pbf,db)=={"way/100":[]}
    # Real PBF geometry crossing an XYZ boundary, through export and publication.
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        x,y=xyz(*PROJECT(139.90061,35.78444))
        _,bottom,right,top=bounds(x,y)
        mid=(bottom+top)/2
        inv=Transformer.from_crs(3857,4326,always_xy=True).transform
        pbf=root/"boundary.osm.pbf"
        writer=osmium.SimpleWriter(str(pbf))
        for i,(px,py) in enumerate([(right-10,mid-10),(right+10,mid-10),
                (right+10,mid+10),(right-10,mid+10),(right-5,mid),(right+5,mid)],1):
            tags={"shop":"yes","name":f"Shop {i}"} if i>4 else {}
            writer.add_node(osmium.osm.mutable.Node(id=i,version=1,visible=True,location=inv(px,py),tags=tags))
        writer.add_way(osmium.osm.mutable.Way(id=123,version=7,visible=True,
                       nodes=[1,2,3,4,1],tags={"building":"yes"}))
        writer.close()
        display=root/"display"
        export(pbf,display,(x,y,x+1,y),display_only=True)
        display_manifest=json.loads((display/"manifest.json").read_text())
        assert not (display/"editing").exists()
        assert not (display/"editing-binary").exists()
        assert all(not any(k.startswith("editing") for k in t) for t in display_manifest["tiles"])
        out=root/"export"
        export(pbf,out,(x,y,x+1,y),binary_editing=True)
        for t in display_manifest["tiles"]:
            rel=Path(str(Z))/str(t["x"])/f'{t["y"]}.mvt'
            assert (display/rel).read_bytes()==(out/rel).read_bytes()
        manifest=json.loads((out/"manifest.json").read_text())
        assert {(t["x"],t["y"]) for t in manifest["tiles"]}=={(x,y),(x+1,y)}
        bundles=[]
        for t in manifest["tiles"]:
            payload=(out/"editing-binary"/str(Z)/str(t["x"])/f'{t["y"]}.bin').read_bytes()
            bundles.append(decode_tile_editing_bundle(payload,t["x"],t["y"],manifest["pbf_sha256"],"way/123"))
        editing=root/"editing"
        export(pbf,editing,(x,y,x+1,y),editing_only=True)
        editing_manifest=json.loads((editing/"manifest.json").read_text())
        assert editing_manifest["format"]=="KED1"
        assert not (editing/str(Z)).exists()
        assert {(t["x"],t["y"]) for t in editing_manifest["tiles"]}=={(x,y),(x+1,y)}
        for t in editing_manifest["tiles"]:
            rel=Path("editing-binary")/str(Z)/str(t["x"])/f'{t["y"]}.bin'
            assert (editing/rel).read_bytes()==(out/rel).read_bytes()
        metrics=manifest["editing_metrics"]
        sizes=[(out/"editing-binary"/str(Z)/str(t["x"])/f'{t["y"]}.bin').stat().st_size
               for t in manifest["tiles"]]
        assert metrics["total_bytes"]==sum(sizes)
        assert metrics["max_tile_bytes"]==max(sizes)
        assert metrics["building_entries"]==2
        assert metrics["seconds"]>=0
        assert bundles[0]==bundles[1]
        assert {e["id"] for e in bundles[0]["tenants"]}=={5,6}
        assert bundles[0]["tenant_metadata"]=={"node/5":{"outsideFootprint":False},"node/6":{"outsideFootprint":False}}
        manifest["pbf_run_id"]="1"
        (out/"manifest.json").write_text(json.dumps(manifest))
        (out/"SOURCE.txt").write_text("Downloaded at (UTC): 2026-12-30T00:00:00+00:00\n")
        subprocess.run([__import__("sys").executable,
            str(Path(__file__).with_name("prepare-mvt-publication.py")),
            "--source",str(out),"--output",str(root/"published"),"--run-id","2"],check=True)
    print("Synthetic XYZ / boundary / MVT round-trip checks passed")

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--pbf",type=Path)
    p.add_argument("--output-dir",type=Path)
    p.add_argument("--mode",choices=["partial","all"],default="partial")
    p.add_argument("--latitude",type=float,default=35.78444)
    p.add_argument("--longitude",type=float,default=139.90061)
    p.add_argument("--grid-size",type=int,default=5)
    p.add_argument("--binary-editing",action="store_true",help="Experimental unpublished editing format")
    p.add_argument("--editing-only",action="store_true",help="Generate binary editing tiles without encoding MVT")
    p.add_argument("--display-only",action="store_true",help="Generate display MVT without editing originals")
    p.add_argument("--self-test",action="store_true")
    args=p.parse_args()
    if args.self_test:
        self_test()
    else:
        if not args.pbf or not args.pbf.is_file() or not args.output_dir:
            p.error("Existing local --pbf and --output-dir required")
        export(args.pbf,args.output_dir,selection(args.mode,args.latitude,args.longitude,args.grid_size),binary_editing=args.binary_editing,display_only=args.display_only,editing_only=args.editing_only)
