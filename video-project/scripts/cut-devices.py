"""Cut the devices out of their plates as feathered RGBA, so they can be placed
on the film's stage instead of filling it. Background is a flat dark colour, so the
alpha is just distance from that colour, smoothed."""
import numpy as np
from PIL import Image, ImageFilter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLATES = ROOT / "plates"

def cutout(src, dst, feather=3.0, pad=8):
    im = Image.open(src).convert("RGB")
    a = np.asarray(im).astype(np.float32)
    h, w, _ = a.shape
    bg = np.median(a[0:6, 0:6].reshape(-1, 3), axis=0)
    dist = np.abs(a - bg).max(axis=2)
    # alpha ramps in over 4..14 levels of difference: kills sensor noise, keeps the edge
    alpha = np.clip((dist - 4.0) / 10.0, 0, 1)
    m = alpha > 0.02
    ys, xs = np.where(m)
    x0, x1 = max(0, xs.min() - pad), min(w, xs.max() + pad + 1)
    y0, y1 = max(0, ys.min() - pad), min(h, ys.max() + pad + 1)
    rgba = np.dstack([a, alpha * 255.0]).astype(np.uint8)
    out = Image.fromarray(rgba, "RGBA").crop((x0, y0, x1, y1))
    if feather:
        al = out.getchannel("A").filter(ImageFilter.GaussianBlur(feather))
        out.putalpha(al)
    out.save(dst)
    print(f"{dst.name}: {out.size[0]}x{out.size[1]} from crop x{x0}..{x1} y{y0}..{y1}")

cutout(PLATES / "laptop-real.png", PLATES / "laptop-cut.png", feather=2.2)
cutout(PLATES / "phone-real.png",  PLATES / "phone-cut.png",  feather=2.2)
cutout(PLATES / "phone-vault.png", PLATES / "phone-vault-cut.png", feather=2.2)
cutout(PLATES / "phone-mandates.png", PLATES / "phone-mandates-cut.png", feather=2.2)
cutout(PLATES / "phone-attack.png", PLATES / "phone-attack-cut.png", feather=2.2)
