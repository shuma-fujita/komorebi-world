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
        db.execute("CREATE TABLE features(x INTEGER,y INTEGER,layer TEXT,props TEXT,geom BLOB)")
        db.execute("CREATE INDEX tile_idx ON features(x,y)")
    def add(self, geom, tags, kind, osm_type, osm_id, version):
        names = layers(tags,kind)
        if not names:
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

def building_editing_groups(buildings, facilities):
    """Prototype ownership index over complete, unquantized local-metre geometries.

    Inputs are (OSM identity, geometry) pairs. Keep ownership independent
    of tile membership; callers duplicate the resulting group across tiles.
    """
    from shapely.strtree import STRtree
    buildings = list(buildings)
    shapes = [g for _, g in buildings]
    tree = STRtree(shapes)
    groups = {key: [] for key, _ in buildings}
    for key, geom in facilities:
        if key in groups:
            continue
        if geom.geom_type == "Point":
            candidates = list(tree.query(geom.buffer(1)))
            inside = [i for i in candidates if shapes[i].covers(geom)]
            near = [i for i in candidates if shapes[i].distance(geom) <= 1]
            owners = inside or (near if len(near) == 1 else [])
        elif geom.geom_type == "Polygon":
            vertices = [Point(p) for p in geom.exterior.coords]
            candidates = tree.query(geom)
            owners = [i for i in candidates if any(shapes[i].covers(p) for p in vertices)]
        else:
            continue
        if owners:
            owner = min(owners, key=lambda i: (shapes[i].area, buildings[i][0]))
            groups[buildings[owner][0]].append(key)
    return {key: sorted(set(children)) for key, children in groups.items()}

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
    return {"building": required[key],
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

def assemble_tile_editing_bundles(pbf, db, buildings, facilities):
    """Join ownership, exact PBF records and XYZ membership.

    Geometry inputs must include neighboring candidates and complete
    footprints in a common local metre coordinate system.
    """
    groups = building_editing_groups(buildings, facilities)
    identities = set()
    for _, tile_groups in tile_building_editing_groups(db, groups):
        for key, children in tile_groups.items():
            identities.add(key)
            identities.update(children)
    records = read_building_editing_records(pbf, identities)
    bundles = {key: materialize_building_editing_group(key, groups[key], records)
               for key in sorted(identities.intersection(groups))}
    for tile, tile_groups in tile_building_editing_groups(db, groups):
        yield tile, {key: bundles[key] for key in tile_groups}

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

def collect_editing_geometry(pbf, db):
    """Collect complete candidate geometries, independent of export clipping.

    Partial exports retain spatial candidates rather than the entire PBF.
    Full-region memory and runtime still require measurement.
    """
    factory = osmium.geom.WKBFactory()
    buildings, facilities = [], []
    # Retain complete footprints, not clipped tile fragments. A two-pass
    # envelope filter includes facilities near any exported building, then
    # competing buildings near the full facility envelopes.
    from shapely.strtree import STRtree
    exported = [wkb.loads(row[0]) for row in db.execute(
        "SELECT DISTINCT geom FROM features WHERE layer='buildings'")]
    if not exported:
        return [], []
    inverse = Transformer.from_crs(3857,4326,always_xy=True).transform
    targets = [transform(inverse,g.buffer(5)).envelope for g in exported]
    target_tree = STRtree(targets)
    candidate_tree = None
    def facility(tags):
        return any(tags.get(k) for k in FACILITIES) or bool(
            (tags.get("brand") or tags.get("brand:wikidata")) and
            (tags.get("name") or tags.get("name:ja")))
    class GeometryReader(osmium.SimpleHandler):
        def node(self,n):
            if candidate_tree is None and n.location.valid() and facility(dict(n.tags)) and len(target_tree.query(Point(n.location.lon,n.location.lat))):
                facilities.append((f"node/{n.id}",Point(n.location.lon,n.location.lat)))
        def area(self,a):
            tags = dict(a.tags)
            building = bool(tags.get("building") and tags["building"] != "no")
            tenant = facility(tags)
            if not building and not tenant:
                return
            try:
                geom = wkb.loads(factory.create_multipolygon(a),hex=True)
            except (RuntimeError,ValueError):
                return
            if not geom.is_valid:
                geom = make_valid(geom)
            if geom.is_empty or geom.geom_type not in ("Polygon","MultiPolygon"):
                return
            key = f"{'way' if a.from_way() else 'relation'}/{a.orig_id()}"
            if candidate_tree is not None and building and len(candidate_tree.query(geom)):
                buildings.append((key,geom))
            if candidate_tree is None and tenant and len(target_tree.query(geom)):
                facilities.append((key,geom))
    GeometryReader().apply_file(str(pbf),locations=True)
    # Include all exported buildings even when they have no tenants.
    # Expand candidate facility envelopes conservatively in Mercator metres.
    candidates = targets + [transform(inverse,transform(PROJECT,g).buffer(5)).envelope
                            for _,g in facilities]
    candidate_tree = STRtree(candidates)
    GeometryReader().apply_file(str(pbf),locations=True)
    # Use a local metric projection centered on the exported region.
    row = db.execute("SELECT x,y FROM features LIMIT 1").fetchone()
    if row is None:
        return [], []
    left,bottom,right,top = bounds(*row)
    lon,lat = Transformer.from_crs(3857,4326,always_xy=True).transform(
        (left+right)/2,(bottom+top)/2)
    project = Transformer.from_crs(4326,
        f"+proj=aeqd +lat_0={lat} +lon_0={lon} +datum=WGS84 +units=m",
        always_xy=True).transform
    return ([(k,transform(project,g)) for k,g in buildings],
            [(k,transform(project,g)) for k,g in facilities])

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

def export(pbf,out,region):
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
                    store.add(Point(n.location.lon,n.location.lat),tags,"point","node",n.id,n.version)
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
                    store.add(LineString(coords),tags,"line","way",w.id,w.version)
            def area(self,a):
                tags = dict(a.tags)
                if not layers(tags,"polygon") or (a.from_way() and not polygonal(tags)):
                    return
                try:
                    geom = wkb.loads(factory.create_multipolygon(a),hex=True)
                except (RuntimeError,ValueError):
                    store.counts["area_errors"] += 1
                    return
                store.add(geom,tags,"polygon","way" if a.from_way() else "relation",
                          a.orig_id(),a.version)
        Handler().apply_file(str(pbf),locations=True)
        db.commit()
        out.mkdir(parents=True)
        tiles = store.write(out)
        if not tiles:
            raise ValueError("No matching OSM features in requested region")
        # Partial mode explicitly accounts for empty tiles without creating fake features.
        present = {(t["x"],t["y"]) for t in tiles}
        empty = [] if region is None else [[x,y] for x in range(region[0],region[2]+1)
            for y in range(region[1],region[3]+1) if (x,y) not in present]
        with pbf.open("rb") as stream:
            digest = hashlib.file_digest(stream,"sha256").hexdigest()
        write_editing_sources(pbf,out,db,tiles,digest)
        report = {"format":"MVT 2.1","zoom":Z,"extent":EXTENT,"scheme":"xyz",
                  "source":"OpenStreetMap contributors","license":"ODbL-1.0",
                  "pbf":pbf.name,"pbf_sha256":digest,"region":region,"tiles":tiles,
                  "empty_tiles":empty,"counts":dict(store.counts),
                  "elapsed_seconds":round(time.monotonic()-started,2)}
        (out/"manifest.json").write_text(json.dumps(report,ensure_ascii=False)+"\n")
        print(f"Generated {len(tiles)} nonempty tiles, {len(empty)} empty, "
              f"{sum(t['bytes'] for t in tiles):,} bytes",flush=True)

def self_test():
    from shapely.geometry import Polygon
    # Ownership is independent of the tile containing a tenant.
    groups = building_editing_groups(
        [("way/1", box(0,0,20,20)), ("way/2", box(5,5,10,10)),
         ("way/3", box(21,0,30,20))],
        [("node/1", Point(2,2)), ("node/2", Point(7,7)),
         ("node/3", Point(20.5,5)), ("node/4", Point(-0.5,5)),
         ("way/4", box(12,12,14,14)), ("way/1", box(0,0,20,20))])
    assert groups == {"way/1": ["node/1","node/4","way/4"],
                      "way/2": ["node/2"], "way/3": []}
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
        writer.add_node(osmium.osm.mutable.Node(id=5,version=2,visible=True,location=(139.90065,35.78445),tags={"shop":"yes"}))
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
            buildings, facilities = collect_editing_geometry(pbf,db)
            assert building_editing_groups(buildings,facilities)=={"way/123":["node/5"]}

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
                [("way/123",box(0,0,20,20))],[("node/5",Point(15,10))]))
            assert set(result)=={(x,y),(x+1,y)}
            assert result[(x,y)]==result[(x+1,y)]
            exact=result[(x,y)]["way/123"]
            assert exact["building"]["version"]==7
            assert exact["tenants"][0]["id"]==5
            assert exact["tenants"][0]["tags"]=={"shop":"yes"}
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
    print("Synthetic XYZ / boundary / MVT round-trip checks passed")

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--pbf",type=Path)
    p.add_argument("--output-dir",type=Path)
    p.add_argument("--mode",choices=["partial","all"],default="partial")
    p.add_argument("--latitude",type=float,default=35.78444)
    p.add_argument("--longitude",type=float,default=139.90061)
    p.add_argument("--grid-size",type=int,default=5)
    p.add_argument("--self-test",action="store_true")
    args=p.parse_args()
    if args.self_test:
        self_test()
    else:
        if not args.pbf or not args.pbf.is_file() or not args.output_dir:
            p.error("Existing local --pbf and --output-dir required")
        export(args.pbf,args.output_dir,selection(args.mode,args.latitude,args.longitude,args.grid_size))
