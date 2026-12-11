"""Prepare a magnitude-ordered faint HYG point-field benchmark, separately from bright stars."""
import hashlib, json, struct
from pathlib import Path
from urllib.request import urlopen
import importlib.util
spec=importlib.util.spec_from_file_location("hyg",Path(__file__).with_name("build-hyg-catalog.py"))
hyg=importlib.util.module_from_spec(spec)
spec.loader.exec_module(hyg)
import csv, io, math

def convert(raw):
    rows=[]
    ids=set()
    for row in csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))):
        if row["id"]=="0" or row["proper"]=="Sol": continue
        mag=float(row["mag"])
        if not math.isfinite(mag): raise ValueError("Invalid magnitude")
        if mag<=6: continue
        ra=float(row["ra"])*15
        dec=float(row["dec"])
        ident=int(row["id"])
        if ident in ids or not 0<=ra<360 or not -90<=dec<=90:
            raise ValueError("Invalid faint source")
        ids.add(ident)
        ci=float(row["ci"]) if row["ci"].strip() else 0.65
        if not math.isfinite(ci): raise ValueError("Invalid color index")
        rows.append((mag,ident,ra,dec,ci))
    rows.sort(key=lambda r:(r[0],r[1]))
    return rows

def main():
    with urlopen(hyg.SOURCE,timeout=120) as response: raw=response.read()
    sha=hashlib.sha256(raw).hexdigest()
    if sha!="d9f69fd86bbf90a4e4d52b4c5c53eacfa6dfc0bfdef85bfd94f095e0bebe4ebd": raise ValueError("Source hash mismatch")
    rows=convert(raw)
    assert len(rows)>=100000
    dest=Path("out/hyg-faint")
    dest.mkdir(parents=True,exist_ok=True)
    # Keep the actual coordinates and magnitudes, independent of display exposure.
    data=b"".join(struct.pack("<Iffff",ident,ra,dec,mag,ci) for mag,ident,ra,dec,ci in rows)
    (dest/"stars.bin").write_bytes(data)
    meta={"source":hyg.SOURCE,"sourceSha256":sha,"dataSha256":hashlib.sha256(data).hexdigest(),"license":hyg.LICENSE,"author":"David Nash / Astronexus","epoch":"J2000.0","count":len(rows),"recordBytes":20,"fields":["HYG id uint32","RA degrees float32","Dec degrees float32","V magnitude float32","B-V color index float32"],"encoding":"little-endian","order":"ascending magnitude then HYG id","changes":"Sun and V<=6 excluded; missing B-V replaced by 0.65; selected fields encoded as binary32","limits":[{"count":n,"faintestMagnitude":rows[n-1][0]} for n in [50000,100000,len(rows)]]}
    (dest/"metadata.json").write_text(json.dumps(meta,indent=2)+"\n")
    print(json.dumps(meta,indent=2))
    print("Binary bytes:",len(data))
if __name__=="__main__": main()
