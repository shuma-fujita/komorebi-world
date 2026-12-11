"""Build a reproducible, separately licensed HYG v4.1 star catalog."""
import argparse
import csv
import hashlib
import io
import json
import math
from pathlib import Path
from urllib.request import urlopen

REV = "c7f7f883fe678cc7680169a50ccd7dcc49b060ce"
SOURCE = f"https://raw.githubusercontent.com/astronexus/HYG-Database/{REV}/hyg/CURRENT/hygdata_v41.csv"
DEST = Path("komorebi3d/celestial-data/hyg-v41-mag6.json")
LICENSE = "https://creativecommons.org/licenses/by-sa/4.0/"

def convert(raw):
    rows = []
    ids = set()
    for row in csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))):
        if row["id"] == "0" or row["proper"] == "Sol":
            continue
        mag = float(row["mag"])
        if not math.isfinite(mag):
            raise ValueError("Invalid magnitude")
        if mag > 6:
            continue
        ra, dec = float(row["ra"]), float(row["dec"])
        ci = float(row["ci"]) if row["ci"].strip() else None
        ident = "HYG:" + row["id"]
        if ident in ids or not (0 <= ra < 24 and -90 <= dec <= 90) or (ci is not None and not math.isfinite(ci)):
            raise ValueError(f"Invalid star: {ident}")
        ids.add(ident)
        rows.append([ident, round(ra * 15, 6), round(dec, 6), mag, ci])
    rows.sort(key=lambda row: int(row[0].split(":")[1]))
    return {"source": SOURCE, "author": "David Nash / Astronexus", "license": LICENSE,
            "sourceSha256": hashlib.sha256(raw).hexdigest(),
            "epoch": "J2000.0", "limitingMagnitude": 6,
            "fields": ["id", "raDegrees", "decDegrees", "magnitude", "colorIndex"],
            "changes": "Sun excluded; magnitude <= 6; selected fields; RA converted from hours to degrees; coordinates rounded to six decimal places; sorted by HYG ID.",
            "stars": rows}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, help="Local copy of pinned HYG CSV")
    parser.add_argument("--output", type=Path, default=DEST)
    args = parser.parse_args()
    if args.input:
        raw = args.input.read_bytes()
    else:
        with urlopen(SOURCE, timeout=120) as response:
            raw = response.read()
    catalog = convert(raw)
    if catalog["sourceSha256"] != "d9f69fd86bbf90a4e4d52b4c5c53eacfa6dfc0bfdef85bfd94f095e0bebe4ebd":
        raise ValueError("Pinned HYG source hash mismatch")
    if len(catalog["stars"]) != 5070:
        raise ValueError(f"Unexpected catalog size: {len(catalog['stars'])}")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf-8")
    print(f"{len(catalog['stars'])} stars; {catalog['sourceSha256']}")

if __name__ == "__main__":
    main()
