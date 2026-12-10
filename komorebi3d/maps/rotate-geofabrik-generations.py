"""Rotate validated Geofabrik generations only when data advances."""
import json
import shutil
import sys
from datetime import datetime
from pathlib import Path

TILES = {"0_0", "-6_-4"}

def read_index(root):
    return json.loads((root / "index.json").read_text())

def instant(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))

def same_data(a, ai, b, bi):
    if set(ai["tiles"]) != set(bi["tiles"]):
        return False
    for key in ai["tiles"]:
        x = json.loads((a / ai["tiles"][key]).read_text())
        y = json.loads((b / bi["tiles"][key]).read_text())
        if x["elements"] != y["elements"]:
            return False
    return True

def copy_generation(src, dst, idx):
    dst.mkdir(parents=True, exist_ok=True)
    for p in dst.glob("tile_*.json"):
        p.unlink()
    for name in idx["tiles"].values():
        shutil.copy2(src / name, dst / name)
    for name in ("index.json", "validation-report.json"):
        shutil.copy2(src / name, dst / name)

def rotate(source, root):
    current = root / "tiles-2km-geofabrik"
    previous = root / "tiles-2km-geofabrik-previous"
    incoming = read_index(source)
    assert set(incoming["tiles"]) == TILES
    if not (current / "index.json").exists():
        copy_generation(source, current, incoming)
        return "initial generation"
    old = read_index(current)
    if incoming.get("bRunId") == old.get("bRunId"):
        return "already published"
    # Prefer the input snapshot time, never the regenerated JSON filename.
    if old.get("pbfDownloadedAt") and incoming.get("pbfDownloadedAt"):
        if instant(incoming["pbfDownloadedAt"]) < instant(old["pbfDownloadedAt"]):
            raise ValueError("Older PBF snapshot")
    elif instant(incoming["bRunCreatedAt"]) < instant(old.get("bRunCreatedAt", old["generatedAt"])):
        raise ValueError("Older generation run")
    if same_data(current, old, source, incoming):
        return "unchanged map data"
    if old.get("pbfSha256") and old["pbfSha256"] == incoming.get("pbfSha256"):
        # Same snapshot rebuilt with new extraction logic: do not rotate.
        copy_generation(source, current, incoming)
        return "same PBF rebuilt"
    # The initial one-tile generation is not a complete previous generation.
    if set(old["tiles"]) == TILES:
        copy_generation(current, previous, old)
    copy_generation(source, current, incoming)
    return "new generation"

if __name__ == "__main__":
    print(rotate(Path(sys.argv[1]), Path(sys.argv[2])))
