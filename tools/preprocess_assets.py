#!/usr/bin/env python3
"""CITY DROP: OUTBREAK - asset preprocessing (Workstream A).

Generates, beside the Step-1 originals in public/assets/images/:
  * <name>_normal.png    tangent-space normal map (Sobel on luminance height)
  * <name>_roughness.png grayscale roughness map (base value per material,
                         modulated by inverted luminance detail)
for the 10 tileable/facade textures, downscaled to max 1024 px.

Slices the two 2x2 prop atlases into public/assets/images/props/*.png,
converting the dark background to feathered alpha via border-connected
flood fill (so dark parts of the subject itself are kept), then trims
transparent margins.

Verifies (does not rewrite) the real-alpha sprites and the pure-black
additive VFX sprites. Prints a manifest of every output file.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
IMG = ROOT / "public" / "assets" / "images"
PROPS = IMG / "props"
MAX_DIM = 1024

# name -> (normal strength, base roughness)
PBR_TARGETS = {
    "road_asphalt": (2.2, 0.92),
    "road_intersection": (2.0, 0.90),
    "sidewalk_tiles": (2.4, 0.85),
    "plaza_concrete": (1.8, 0.88),
    "building_apartment": (1.6, 0.80),
    "building_commercial": (1.5, 0.72),
    "building_shopfront": (1.6, 0.62),
    "building_warehouse": (1.8, 0.85),
    "weapon_ar_metal_tile": (1.2, 0.45),
    "creature_skin_tile": (2.6, 0.58),
}

ATLAS_SLICES = {
    "props_cover_atlas.png": ["prop_crate", "prop_ammo_box",
                              "prop_road_barrier", "prop_oil_barrel"],
    "props_street_sheet.png": ["prop_dustbin", "prop_bollard",
                               "prop_barricade", "prop_medkit"],
}  # order: TL, TR, BL, BR

manifest = []  # (path, size, bytes)


def record(path: Path):
    with Image.open(path) as im:
        manifest.append((path.relative_to(ROOT), im.size, path.stat().st_size))


def load_rgb(name: str) -> Image.Image:
    im = Image.open(IMG / f"{name}.png").convert("RGB")
    if max(im.size) > MAX_DIM:
        im.thumbnail((MAX_DIM, MAX_DIM), Image.LANCZOS)
    return im


def luminance(im: Image.Image) -> np.ndarray:
    a = np.asarray(im).astype(np.float32) / 255.0
    return a @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


def make_normal(height: np.ndarray, strength: float) -> Image.Image:
    # Slight blur first so JPEG-ish noise doesn't become sparkle; wrap
    # padding keeps tileable textures seamless across the border.
    h = ndimage.gaussian_filter(height, 0.8, mode="wrap")
    sobel_x = np.array([[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]], np.float32)
    sobel_y = sobel_x.T
    dx = ndimage.convolve(h, sobel_x, mode="wrap") * strength
    dy = ndimage.convolve(h, sobel_y, mode="wrap") * strength
    # Tangent space, OpenGL convention (green up): bright = raised.
    nx, ny, nz = -dx, dy, np.ones_like(dx)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.stack([nx * inv, ny * inv, nz * inv], axis=-1)
    return Image.fromarray(((rgb * 0.5 + 0.5) * 255).clip(0, 255).astype(np.uint8))


def make_roughness(lum: np.ndarray, base: float) -> Image.Image:
    # Darker / recessed detail reads rougher; bright worn areas smoother.
    detail = ndimage.gaussian_filter(lum, 1.2, mode="wrap")
    local = np.abs(lum - ndimage.gaussian_filter(lum, 4.0, mode="wrap"))
    # Centered on the material base so the map average stays at `base`.
    rough = base + (detail.mean() - detail) * 0.35 + (local - local.mean()) * 0.8
    rough = ndimage.gaussian_filter(rough, 0.6, mode="wrap")
    return Image.fromarray((rough.clip(0.05, 1.0) * 255).astype(np.uint8), "L")


def pbr_maps():
    for name, (strength, base_rough) in PBR_TARGETS.items():
        im = load_rgb(name)
        lum = luminance(im)
        normal_path = IMG / f"{name}_normal.png"
        rough_path = IMG / f"{name}_roughness.png"
        make_normal(lum, strength).save(normal_path, optimize=True)
        make_roughness(lum, base_rough).save(rough_path, optimize=True)
        record(normal_path)
        record(rough_path)


def background_alpha(cell: Image.Image) -> Image.Image:
    """Dark background -> feathered alpha, keeping the subject.

    Both atlases sit on a near-neutral dark gradient (channel spread < 9,
    luminance < 58) while the subjects are tinted/textured, so background
    candidates are low-saturation dark pixels; only candidates connected
    to the border become transparent, so dark shading inside the subject
    survives. The soft ground shadow under each prop is kept (it reads as
    a contact shadow in-game); isolated speckles are removed.
    """
    a = np.asarray(cell).astype(np.float32)
    saturation = a.max(axis=2) - a.min(axis=2)
    luminance = a.mean(axis=2)
    candidate = (saturation < 9) & (luminance < 58)
    labels, _ = ndimage.label(candidate)
    border_labels = set(np.unique(np.concatenate(
        [labels[0], labels[-1], labels[:, 0], labels[:, -1]]))) - {0}
    subject = ~np.isin(labels, list(border_labels))
    # Drop isolated opaque speckles (keep every component >= 300 px so
    # thin parts like barricade legs, which connect to the body, stay).
    comp, count = ndimage.label(subject)
    if count > 1:
        sizes = ndimage.sum(subject, comp, range(1, count + 1))
        keep = np.zeros(count + 1, bool)
        keep[1:] = sizes >= 300
        subject = keep[comp]
    subject = ndimage.binary_closing(subject, iterations=1)
    # Blur + re-threshold curve: smooths the ragged ground-shadow edge
    # while keeping the subject silhouette crisp.
    soft = ndimage.gaussian_filter(subject.astype(np.float32), 2.2)
    alpha = np.clip((soft - 0.32) / 0.36, 0, 1)
    rgba = np.dstack([np.asarray(cell), (alpha * 255).clip(0, 255).astype(np.uint8)])
    return Image.fromarray(rgba, "RGBA")


def slice_atlases():
    PROPS.mkdir(parents=True, exist_ok=True)
    for atlas_name, names in ATLAS_SLICES.items():
        atlas = Image.open(IMG / atlas_name).convert("RGB")
        w, h = atlas.size
        cells = [(0, 0), (w // 2, 0), (0, h // 2), (w // 2, h // 2)]
        for (x, y), name in zip(cells, names):
            cell = atlas.crop((x, y, x + w // 2, y + h // 2))
            prop = background_alpha(cell)
            bbox = prop.getchannel("A").point(lambda v: 255 if v > 10 else 0).getbbox()
            if bbox:
                pad = 8
                bbox = (max(0, bbox[0] - pad), max(0, bbox[1] - pad),
                        min(prop.width, bbox[2] + pad), min(prop.height, bbox[3] + pad))
                prop = prop.crop(bbox)
            out = PROPS / f"{name}.png"
            prop.save(out, optimize=True)
            record(out)


def verify_sprites():
    print("Sprite verification (originals left untouched):")
    for name in ["prop_tree_foliage_alpha.png", "blood_vignette_alpha.png"]:
        im = Image.open(IMG / name)
        alpha = np.asarray(im)[:, :, 3] if im.mode == "RGBA" else None
        ok = alpha is not None and alpha.min() == 0 and alpha.max() > 200
        print(f"  {name}: mode={im.mode} alpha_min={alpha.min() if alpha is not None else '-'} "
              f"alpha_max={alpha.max() if alpha is not None else '-'} real_alpha={'OK' if ok else 'NEEDS FIX'}")
    for name in ["muzzle_flash_alpha.png", "hit_spark_alpha.png"]:
        a = np.asarray(Image.open(IMG / name).convert("RGB"))
        corners = [tuple(a[0, 0]), tuple(a[0, -1]), tuple(a[-1, 0]), tuple(a[-1, -1])]
        ok = all(c == (0, 0, 0) for c in corners)
        print(f"  {name}: corners={corners} pure_black={'OK (additive-ready)' if ok else 'NEEDS FIX'}")


def main():
    pbr_maps()
    slice_atlases()
    verify_sprites()
    print(f"\nManifest ({len(manifest)} output files):")
    print(f"{'file':58s} {'dimensions':>11s} {'bytes':>10s}")
    total = 0
    for path, size, nbytes in manifest:
        total += nbytes
        flag = "  <-- OVER 45MB!" if nbytes >= 45 * 1024 * 1024 else ""
        print(f"{str(path):58s} {size[0]}x{size[1]:<6d} {nbytes:>10,d}{flag}")
    print(f"{'TOTAL':58s} {'':>11s} {total:>10,d}  ({total / 1024 / 1024:.2f} MB)")


if __name__ == "__main__":
    main()
