#!/usr/bin/env python3
"""Validate a generated MVT artifact and create an immutable-by-commit snapshot."""
import argparse
from datetime import datetime
import hashlib
import json
from pathlib import Path
import re
import tempfile

import brotli
import mapbox_vector_tile

ZOOM, EXTENT, LIMIT = 15, 16384, 32768

def require(ok, message):
    if not ok:
        raise ValueError(message)

def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))

def valid_xy(x,y):
    return type(x) is int and type(y) is int and 0 <= x < LIMIT and 0 <= y < LIMIT

def source_time(path):
    prefix = "Downloaded at (UTC): "
    times = [s[len(prefix):] for s in path.read_text(encoding="utf-8").splitlines()
             if s.startswith(prefix)]
    require(len(times)==1, "Missing source download timestamp")
    stamp = datetime.fromisoformat(times[0].replace("Z","+00:00"))
    require(stamp.tzinfo is not None, "Source timestamp needs timezone")
    return stamp

def validate_bundle_records(bundle):
    def positive(v):
        return type(v) is int and 0 < v <= 9007199254740991
    def position(p):
        return all(type(p.get(k)) in (int,float) and abs(p[k])<=limit
                   for k,limit in (("lat",90),("lon",180)))
    require(isinstance(bundle["tenants"],list) and isinstance(bundle["dependencies"],dict),
            "Invalid bundle structure")
    if "tenant_metadata" in bundle:
        metadata=bundle["tenant_metadata"]
        require(isinstance(metadata,dict) and set(metadata)=={f"{e['type']}/{e['id']}" for e in bundle["tenants"]},
                "Tenant metadata identity mismatch")
        require(all(isinstance(v,dict) and set(v)=={"outsideFootprint"} and type(v["outsideFootprint"]) is bool
                    for v in metadata.values()),"Invalid tenant metadata")
    records=[bundle["building"],*bundle["tenants"],*bundle["dependencies"].values()]
    identities={}
    for e in records:
        kind=e["type"]
        require(kind in ("node","way","relation") and positive(e["id"]) and positive(e["version"])
                and e["visible"] is True and isinstance(e["tags"],dict)
                and all(isinstance(v,str) for v in e["tags"].values()),"Invalid bundle record")
        key=f"{kind}/{e['id']}"
        require(key not in identities,"Duplicate bundle record")
        identities[key]=e
        if kind=="node":
            require(position(e),"Invalid node position")
        elif kind=="way":
            require(isinstance(e["nodes"],list) and isinstance(e["geometry"],list)
                    and len(e["nodes"])==len(e["geometry"])>=2
                    and all(positive(n) for n in e["nodes"])
                    and all(position(p) for p in e["geometry"]),"Invalid way geometry")
        else:
            require(isinstance(e["members"],list) and all(m["type"] in ("node","way","relation")
                    and positive(m["ref"]) and isinstance(m["role"],str) for m in e["members"]),
                    "Invalid relation members")
    for key,e in bundle["dependencies"].items():
        require(key==f"{e['type']}/{e['id']}","Dependency identity mismatch")
    for e in records:
        if e["type"]=="way":
            for n,p in zip(e["nodes"],e["geometry"]):
                node=identities.get(f"node/{n}")
                require(node is not None and all(node[k]==p[k] for k in ("lat","lon")),
                        "Missing or inconsistent way node")
        elif e["type"]=="relation":
            require(all(f"{m['type']}/{m['ref']}" in identities for m in e["members"]),
                    "Missing relation member")

def validate_binary_editing(payload, x, y, digest, meta):
    """Validate the complete index before any binary artifact can be published."""
    import struct
    import zlib
    require(len(payload)==meta["bytes"] and hashlib.sha256(payload).hexdigest()==meta["sha256"],
            "Binary editing checksum mismatch")
    require(len(payload)>=49,"Truncated binary editing header")
    magic,z,tx,ty,sha,length=struct.unpack_from(">4sBII32sI",payload)
    require((magic,z,tx,ty,sha)==(b"KED1",ZOOM,x,y,bytes.fromhex(digest)),
            "Binary editing provenance mismatch")
    start=49+length
    require(start<=len(payload),"Truncated binary editing index")
    def unique(pairs):
        result={}
        for k,v in pairs:
            require(k not in result,"Duplicate editing key")
            result[k]=v
        return result
    index=json.loads(payload[49:start],object_pairs_hook=unique)
    require(isinstance(index,dict) and len(index)==meta["buildings"],"Binary editing count mismatch")
    cursor=0
    bundles={}
    for key,span in index.items():
        require(re.fullmatch(r"(way|relation)/[1-9][0-9]*",key),"Invalid building key")
        require(isinstance(span,list) and len(span)==2 and all(type(v) is int for v in span),
                "Invalid binary editing span")
    for key,span in sorted(index.items(),key=lambda item:item[1][0]):
        offset,count=span
        require(offset==cursor and count>0 and start+offset+count<=len(payload),"Invalid binary editing bounds")
        decoder=zlib.decompressobj()
        # Match the browser decoder's existing 64 MiB per-building limit.
        limit=64*1024*1024
        raw=decoder.decompress(payload[start+offset:start+offset+count],limit+1)
        require(len(raw)<=limit and decoder.eof and not decoder.unused_data
                and not decoder.unconsumed_tail,"Invalid or oversized binary editing compression")
        bundle=json.loads(raw,object_pairs_hook=unique)
        building=bundle["building"]
        require(f"{building['type']}/{building['id']}"==key,"Binary building identity mismatch")
        validate_bundle_records(bundle)
        bundles[key]=bundle
        cursor+=count
    require(start+cursor==len(payload),"Unexpected binary editing bytes")
    return bundles

def prepare(source, output, run_id):
    require(re.fullmatch(r"[0-9]+",run_id), "Invalid generation run ID")
    require(not output.exists(), "Output must not exist")
    require(not any(p.is_symlink() for p in source.rglob("*")), "Artifact contains symlinks")
    m = read_json(source/"manifest.json")
    require(m["format"] in ("MVT 2.1","KED1") and m["zoom"]==ZOOM and
            m["extent"]==EXTENT and m["scheme"]=="xyz", "Unexpected tile format")
    require(m["source"]=="OpenStreetMap contributors" and m["license"]=="ODbL-1.0",
            "Missing source attribution")
    require(re.fullmatch(r"[0-9a-f]{64}",m["pbf_sha256"]), "Invalid PBF checksum")
    require(re.fullmatch(r"[0-9]+",m["pbf_run_id"]), "Invalid PBF run ID")
    require(re.fullmatch(r"[A-Za-z0-9._-]+\.osm\.pbf",m["pbf"]), "Invalid PBF name")
    stamp = source_time(source/"SOURCE.txt")
    expected = {}
    for t in m["tiles"]:
        x,y=t["x"],t["y"]
        require(valid_xy(x,y) and (x,y) not in expected, "Invalid or duplicate XYZ")
        expected[x,y]=t
    require(expected, "No nonempty tiles")
    empty=set()
    for x,y in m["empty_tiles"]:
        require(valid_xy(x,y) and (x,y) not in expected and (x,y) not in empty,
                "Invalid empty tile")
        empty.add((x,y))
    region=m["region"]
    if region is not None:
        a,b,c,d=region
        require(valid_xy(a,b) and valid_xy(c,d) and a<=c and b<=d, "Invalid region")
        require(all(a<=x<=c and b<=y<=d for x,y in expected.keys()|empty)
                and len(expected)+len(empty)==(c-a+1)*(d-b+1), "Incomplete partial grid")
    else:
        require(not empty, "Unexpected empty tiles in full export")
    if m["format"]=="KED1":
        require(m.get("editing_binary_format")=="KED1","Missing editing format")
        allowed={"manifest.json","SOURCE.txt"}|{f"editing-binary/15/{x}/{y}.bin" for x,y in expected}
        require({p.relative_to(source).as_posix() for p in source.rglob("*") if p.is_file()}==allowed,
                "Missing or unexpected editing artifact files")
        output.mkdir(parents=True)
        hashes={}
        for (x,y),t in sorted(expected.items()):
            require(set(t)=={"x","y","editing_binary"},"Unexpected editing inventory fields")
            rel=Path("editing-binary")/str(ZOOM)/str(x)/f"{y}.bin"
            payload=(source/rel).read_bytes()
            bundles=validate_binary_editing(payload,x,y,m["pbf_sha256"],t["editing_binary"])
            for key,bundle in bundles.items():
                digest=hashlib.sha256(json.dumps(bundle,sort_keys=True,separators=(",",":")).encode()).hexdigest()
                require(hashes.setdefault(key,digest)==digest,"Cross-tile editing bundle mismatch")
            dest=output/rel
            dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_bytes(payload)
        m.update(publication_schema=1,editing_run_id=run_id,pbf_downloaded_at=stamp.isoformat(),
                 editing_binary_template="editing-binary/15/{x}/{y}.bin")
        (output/"manifest.json").write_text(json.dumps(m,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8")
        (output/"SOURCE.txt").write_bytes((source/"SOURCE.txt").read_bytes())
        print(f"Validated {len(expected)} editing tiles")
        return
    allowed={"manifest.json","SOURCE.txt"}|{f"15/{x}/{y}.mvt" for x,y in expected}
    editing=any('editing' in t for t in expected.values())
    if editing:
        require(all('editing' in t for t in expected.values()), 'Incomplete editing coverage')
        allowed |= {f'editing/15/{x}/{y}.json' for x,y in expected}
    binary=m.get("editing_binary_format")=="KED1"
    require(not (binary and editing),"Mixed editing formats")
    require(all(("editing_binary" in t)==binary for t in expected.values()),"Incomplete binary editing coverage")
    if binary:
        allowed |= {f'editing-binary/15/{x}/{y}.bin' for x,y in expected}
    actual={p.relative_to(source).as_posix() for p in source.rglob("*") if p.is_file()}
    require(actual==allowed, "Missing or unexpected artifact files")
    output.mkdir(parents=True)
    entries=[]
    bundle_hashes={}
    for (x,y),t in sorted(expected.items()):
        rel=Path(str(ZOOM))/str(x)/f"{y}.mvt"
        raw=(source/rel).read_bytes()
        require(len(raw)==t["bytes"] and len(raw)>0, f"Byte mismatch {rel}")
        decoded=mapbox_vector_tile.decode(raw)
        require(decoded and all(l["version"]==2 and l["extent"]==EXTENT
                               for l in decoded.values()), f"Invalid MVT {rel}")
        require(sum(len(l["features"]) for l in decoded.values())==t["features"],
                f"Feature count mismatch {rel}")
        require(all(f["properties"].get("osm_type") in ("node","way","relation")
                    and isinstance(f["properties"].get("osm_id"),str)
                    and f["properties"]["osm_id"].isdigit()
                    for l in decoded.values() for f in l["features"]), f"Missing OSM identity {rel}")
        if editing:
            edit_rel=Path("editing")/str(ZOOM)/str(x)/f"{y}.json"
            payload=(source/edit_rel).read_bytes()
            meta=t["editing"]
            require(len(payload)==meta["bytes"] and hashlib.sha256(payload).hexdigest()==meta["sha256"],f"Editing checksum mismatch {edit_rel}")
            doc=json.loads(payload)
            require(doc["schemaVersion"]==1 and doc["source"]==m["source"] and doc["pbf_sha256"]==m["pbf_sha256"] and (doc["z"],doc["x"],doc["y"])==(ZOOM,x,y),f"Editing provenance mismatch {edit_rel}")
            records=doc["elements"]
            identities={(e["type"],str(e["id"])):e for e in records}
            require(len(records)==len(identities)==meta["elements"],f"Duplicate editing identities {edit_rel}")
            for layer in decoded.values():
                for f in layer["features"]:
                    props=f["properties"]
                    e=identities.get((props["osm_type"],props["osm_id"]))
                    require(e is not None and type(e["version"]) is int and e["version"]>0 and e["version"]==props.get("osm_version") and e["visible"] is True and isinstance(e["tags"],dict),f"Editing identity/version mismatch {edit_rel}")
                    require((e["type"]=="node" and isinstance(e.get("lat"),(int,float)) and isinstance(e.get("lon"),(int,float))) or (e["type"]=="way" and isinstance(e.get("nodes"),list) and len(e["nodes"])==len(e.get("geometry",[])) and len(e["nodes"])>=2) or (e["type"]=="relation" and isinstance(e.get("members"),list)),f"Incomplete editing record {edit_rel}")
            dest=output/edit_rel
            dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_bytes(payload)
        if binary:
            edit_rel=Path("editing-binary")/str(ZOOM)/str(x)/f"{y}.bin"
            payload=(source/edit_rel).read_bytes()
            bundles=validate_binary_editing(payload,x,y,m["pbf_sha256"],t["editing_binary"])
            buildings={f"{f['properties']['osm_type']}/{f['properties']['osm_id']}":f['properties']['osm_version']
                       for f in decoded.get("buildings",{}).get("features",[])}
            require(set(bundles)==set(buildings),"Binary building coverage mismatch")
            for key,bundle in bundles.items():
                require(bundle["building"]["version"]==buildings[key],"Binary building version mismatch")
                digest=hashlib.sha256(json.dumps(bundle,sort_keys=True,separators=(",",":")).encode()).hexdigest()
                require(bundle_hashes.setdefault(key,digest)==digest,"Cross-tile editing bundle mismatch")
            dest=output/edit_rel
            dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_bytes(payload)
        compressed=brotli.compress(raw,quality=9)
        require(brotli.decompress(compressed)==raw, f"Brotli mismatch {rel}")
        target=output/rel
        target.parent.mkdir(parents=True,exist_ok=True)
        target.write_bytes(raw)
        target.with_suffix(".mvt.br").write_bytes(compressed)
        entries.append({**t,"sha256":hashlib.sha256(raw).hexdigest(),
                        "brotli_bytes":len(compressed),
                        "brotli_sha256":hashlib.sha256(compressed).hexdigest()})
    m.update(tiles=entries,publication_schema=1,mvt_run_id=run_id,
             pbf_downloaded_at=stamp.isoformat(),
             tile_template="15/{x}/{y}.mvt",
             brotli_template="15/{x}/{y}.mvt.br",
             brotli_transport="explicit-decompression",
             raw_bytes=sum(t["bytes"] for t in entries),
             brotli_bytes=sum(t["brotli_bytes"] for t in entries))
    if editing:
        m["editing_template"]="editing/15/{x}/{y}.json"
    if binary:
        m["editing_binary_template"]="editing-binary/15/{x}/{y}.bin"
    (output/"manifest.json").write_text(json.dumps(m,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8")
    (output/"SOURCE.txt").write_bytes((source/"SOURCE.txt").read_bytes())
    print(f"Validated {len(entries)} tiles: raw {m['raw_bytes']:,} bytes, Brotli {m['brotli_bytes']:,} bytes")

def check_replacement(target, output):
    old=target/"manifest.json"
    if not old.exists():
        require(not target.exists() or not any(target.iterdir()),"Unrecognized existing distribution")
        return
    a,b=read_json(old),read_json(output/"manifest.json")
    require(a["format"]==b["format"],"Refusing different publication format")
    require(a.get("publication_schema")==1,"Unrecognized existing distribution schema")
    require(datetime.fromisoformat(b["pbf_downloaded_at"])>=datetime.fromisoformat(a["pbf_downloaded_at"]),
            "Refusing older PBF snapshot")
    require(not (a.get("editing_template") or a.get("editing_binary_template")) or (b.get("editing_template") or b.get("editing_binary_template")),"Refusing removal of editing originals")
    require(not a.get("editing_binary_template") or b.get("editing_binary_template"),"Refusing binary editing downgrade")
    require(a["pbf"]==b["pbf"],"Refusing different PBF source in same publication directory")
    if a["region"] is None:
        require(b["region"] is None,"Refusing replacement of full snapshot by partial snapshot")
    elif b["region"] is not None:
        x0,y0,x1,y1=a["region"]
        u0,v0,u1,v1=b["region"]
        require(u0<=x0 and v0<=y0 and u1>=x1 and v1>=y1,
                "Refusing partial replacement that removes published coverage")

def self_test():
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp); src=root/"src"; out=root/"out"
        p=src/"15/1/2.mvt";p.parent.mkdir(parents=True)
        raw=mapbox_vector_tile.encode([{"name":"roads","features":[{"geometry":"LINESTRING (0 0, 1 1)","properties":{"osm_type":"way","osm_id":"123","osm_version":7}}]}],default_options={"extents":EXTENT})
        p.write_bytes(raw)
        m={"format":"MVT 2.1","zoom":15,"extent":EXTENT,"scheme":"xyz",
           "source":"OpenStreetMap contributors","license":"ODbL-1.0","pbf_sha256":"a"*64,
           "pbf_run_id":"1","pbf":"test.osm.pbf","tiles":[{"x":1,"y":2,"bytes":len(raw),"features":1}],
           "empty_tiles":[],"region":[1,2,1,2]}
        (src/"manifest.json").write_text(json.dumps(m))
        (src/"SOURCE.txt").write_text("Downloaded at (UTC): 2026-12-30T00:00:00+00:00\n")
        prepare(src,out,"2")
        require(brotli.decompress((out/"15/1/2.mvt.br").read_bytes())==raw,"Round trip failed")
        check_replacement(out,out)
        import struct,zlib
        node={"type":"node","id":11,"version":1,"visible":True,"tags":{},"lat":35.0,"lon":139.0}
        bundle={"building":{"type":"way","id":123,"version":7,"visible":True,"tags":{"building":"yes"},"nodes":[11,11],"geometry":[{"lat":35.0,"lon":139.0}]*2},"tenants":[],"dependencies":{"node/11":node}}
        validate_bundle_records(bundle)
        try:
            validate_bundle_records({**bundle,"dependencies":{}})
        except ValueError:
            pass
        else:
            raise AssertionError("Missing way dependency accepted")
        block=zlib.compress(json.dumps(bundle).encode())
        index=json.dumps({"way/123":[0,len(block)]}).encode()
        binary=struct.pack(">4sBII32sI",b"KED1",15,1,2,bytes.fromhex("a"*64),len(index))+index+block
        meta={"bytes":len(binary),"sha256":hashlib.sha256(binary).hexdigest(),"buildings":1}
        require(validate_binary_editing(binary,1,2,"a"*64,meta)=={"way/123":bundle},"Binary round trip failed")
        editing_src=root/"editing-src"
        editing_file=editing_src/"editing-binary/15/1/2.bin"
        editing_file.parent.mkdir(parents=True)
        editing_file.write_bytes(binary)
        (editing_src/"manifest.json").write_text(json.dumps({**m,"format":"KED1",
            "editing_binary_format":"KED1","tiles":[{"x":1,"y":2,"editing_binary":meta}]}))
        (editing_src/"SOURCE.txt").write_bytes((src/"SOURCE.txt").read_bytes())
        editing_out=root/"editing-out"
        prepare(editing_src,editing_out,"3")
        require((editing_out/"editing-binary/15/1/2.bin").read_bytes()==binary,"Editing publication changed bytes")
        require(not (editing_out/"15").exists(),"Editing publication contains MVT")
        check_replacement(editing_out,editing_out)
        for bad in (binary[:-1],binary+b"x"):
            badmeta={**meta,"bytes":len(bad),"sha256":hashlib.sha256(bad).hexdigest()}
            try:
                validate_binary_editing(bad,1,2,"a"*64,badmeta)
            except ValueError:
                pass
            else:
                raise AssertionError("Invalid binary editing bounds accepted")
        edit=src/"editing/15/1/2.json"
        edit.parent.mkdir(parents=True)
        record={"type":"way","id":123,"version":7,"visible":True,"tags":{"highway":"residential"},"nodes":[11,12],"geometry":[{"lat":35.1234567,"lon":139.1234567},{"lat":35.1234568,"lon":139.1234568}]}
        doc={"schemaVersion":1,"source":m["source"],"pbf_sha256":m["pbf_sha256"],"z":15,"x":1,"y":2,"elements":[record]}
        def write_edit():
            payload=json.dumps(doc).encode()
            edit.write_bytes(payload)
            m["tiles"][0]["editing"]={"bytes":len(payload),"sha256":hashlib.sha256(payload).hexdigest(),"elements":1}
            (src/"manifest.json").write_text(json.dumps(m))
        write_edit()
        edited=root/"edited"
        prepare(src,edited,"3")
        require((edited/"editing/15/1/2.json").read_bytes()==edit.read_bytes(),"Exact original changed")
        require(read_json(edited/"manifest.json")["editing_template"]=="editing/15/{x}/{y}.json","Missing editing template")
        for field,value in (("version",8),("nodes",[])):
            previous=record[field]
            record[field]=value
            write_edit()
            try:
                prepare(src,root/("bad-"+field),"4")
            except ValueError:
                pass
            else:
                raise AssertionError("Invalid editing original accepted: "+field)
            record[field]=previous
        write_edit()
        try:
            check_replacement(edited,out)
        except ValueError:
            pass
        else:
            raise AssertionError("Editing coverage removal accepted")
        (src/"15/1/2.mvt").write_bytes(raw+b"x")
        try:
            prepare(src,root/"bad","3")
        except ValueError:
            pass
        else:
            raise AssertionError("Corrupt artifact accepted")
    print("Publication self-test passed")

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source",type=Path)
    p.add_argument("--output",type=Path)
    p.add_argument("--run-id")
    p.add_argument("--check-replacement",type=Path)
    p.add_argument("--self-test",action="store_true")
    args=p.parse_args()
    if args.self_test:
        self_test()
    elif args.check_replacement is not None:
        check_replacement(args.check_replacement,args.output)
    elif args.source and args.output and args.run_id:
        prepare(args.source,args.output,args.run_id)
    else:
        p.error("Missing arguments")
