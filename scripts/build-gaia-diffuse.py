"""Prepare a low-resolution diffuse observed sky candidate, not a calibrated faint-star-only map."""
import argparse
import hashlib
import io
import json
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

import numpy as np
from astropy.io import fits
from astropy.wcs import WCS
from scipy.ndimage import median_filter, gaussian_filter

WIDTH, HEIGHT = 512, 256
ID = "CDS/P/DM/flux-G/I/355/gaiadr3"
BASE = "https://alasky.cds.unistra.fr/hips-image-services/hips2fits"
PARAMS = dict(hips=ID, width=1024, height=512, ra=180, dec=0, fov=360, projection="CAR", coordsys="icrs", format="fits")
SOURCE = BASE + "?" + urlencode(PARAMS)
LICENSE = "https://opendatacommons.org/licenses/odbl/1-0/"

def convert(raw):
    with fits.open(io.BytesIO(raw)) as hdus:
        hdu = next(h for h in hdus if h.data is not None and h.data.ndim == 2)
        data = np.asarray(hdu.data, dtype=np.float64)
        wcs = WCS(hdu.header).celestial
        # Explicit ICRS pixel centers: x increases with RA, y increases with declination.
        ra, dec = np.meshgrid((np.arange(WIDTH)+.5)*360/WIDTH, (np.arange(HEIGHT)+.5)*180/HEIGHT-90)
        x, y = wcs.world_to_pixel_values(ra, dec)
        if not np.isfinite(x).all() or not np.isfinite(y).all():
            raise ValueError("Incomplete WCS coverage")
        ix, iy = np.rint(x).astype(int), np.rint(y).astype(int)
        if (ix<0).any() or (ix>=data.shape[1]).any() or (iy<0).any() or (iy>=data.shape[0]).any():
            raise ValueError("Out of bounds WCS")
        flux = data[iy,ix]
    if not np.isfinite(flux).all() or (flux<0).any() or not (flux>0).any():
        raise ValueError("Invalid observed flux")
    # Suppress isolated bright peaks, not an exact removal of catalog stars.
    local = median_filter(flux,size=(3,3),mode="wrap")
    diffuse = gaussian_filter(np.minimum(flux,3*local),sigma=.65,mode=("nearest","wrap"))
    scale = float(np.percentile(diffuse,99.5))
    if not np.isfinite(scale) or scale<=0:
        raise ValueError("Invalid normalization")
    # Store 16-bit linear values relative to a recorded flux scale.
    limit = float(diffuse.max())
    encoded = np.rint(diffuse/limit*65535).astype("<u2")
    meta = dict(source=SOURCE,sourceSha256=hashlib.sha256(raw).hexdigest(),license=LICENSE,
        attribution="ESA/Gaia/DPAC; CDS, T. Boch; CNRS/Universite de Strasbourg",
        doi="https://doi.org/10.5270/esa-qa4lep3",width=WIDTH,height=HEIGHT,
        coordinates="ICRS; RA increasing eastward from 0; Dec increasing from -90; pixel centers",
        unit="count/s/sr",encoding="uint16 little-endian row-major",maxFlux=limit,
        percentile99_5=scale,method="nearest WCS sampling; 3x3 median-based peak suppression; Gaussian smoothing sigma 0.65 pixels; linear quantization",
        limitation="All-source G-band map; isolated peaks suppressed, individual HYG sources not exactly subtracted. Not calibrated for human vision. Candidate only.")
    return encoded.tobytes(),meta

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input",type=Path)
    parser.add_argument("--output",type=Path,default=Path("out/gaia-diffuse"))
    args=parser.parse_args()
    if args.input:
        raw=args.input.read_bytes()
    else:
        with urlopen(SOURCE,timeout=180) as response:
            raw=response.read()
    data,meta=convert(raw)
    args.output.mkdir(parents=True,exist_ok=True)
    (args.output/"gaia-dr3-g-diffuse.u16").write_bytes(data)
    (args.output/"metadata.json").write_text(json.dumps(meta,indent=2)+"\n")
    print(json.dumps(meta,indent=2))
    print(f"Generated {len(data)} bytes")

if __name__=="__main__":
    main()
