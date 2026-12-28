"""Turns render.py's output into the files the /room page uses.

    python pack.py <workdir> <assets folder>
"""
import os, shutil, sys
import numpy as np
from PIL import Image

work, assets = sys.argv[1:3]
save = lambda image, name, **kw: image.save(f"{assets}/monitor-room{name}.webp", method=6, **kw)

if os.path.exists(f"{work}/room.png"):
    save(Image.open(f"{work}/room.png").convert("RGB"), "", quality=82)
shutil.copy(f"{work}/room.json", f"{assets}/monitor-room.json")

masks = np.asarray(Image.open(f"{work}/masks.png").convert("RGB"), np.float32) / 255
def layer(rgb, alpha, size=None):
    a = np.empty(alpha.shape + (4,), np.uint8); a[..., :3] = rgb; a[..., 3] = np.clip(alpha, 0, 1) * 255
    image = Image.fromarray(a, "RGBA")
    return image.resize(size, Image.LANCZOS) if size else image
save(layer((255, 255, 255), masks[..., 0]), "-glass", quality=50, alpha_quality=80)
save(layer((255, 255, 255), masks[..., 1]), "-depth", quality=50, alpha_quality=70)

# Drifting mist: cloud noise that repeats seamlessly in both directions.
n = 512; rng = np.random.default_rng(8)
fy, fx = np.meshgrid(np.fft.fftfreq(n) * n, np.fft.rfftfreq(n) * n, indexing="ij")
radius = np.hypot(fx, fy * 1.7); radius[0, 0] = 1
spectrum = np.exp(2j * np.pi * rng.random(radius.shape)) / radius ** 1.75; spectrum[radius < 1.5] = 0
cloud = np.fft.irfft2(spectrum, (n, n)); cloud = (cloud - cloud.mean()) / cloud.std()
save(layer((112, 130, 122), np.clip(.40 + cloud * .30, 0, 1)), "-mist", quality=50, alpha_quality=70)
