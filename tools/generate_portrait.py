#!/usr/bin/env python3
"""Generate portrait-data.js for the Living ASCII Portrait canvas wallpaper."""

import argparse
import json
import math
from pathlib import Path
from PIL import Image, ImageEnhance, ImageFilter, ImageOps

# Character ramp from empty/dark to dense/bright (monochrome white on black)
ASCII_RAMP = " .'`^\",:;!~+-=?*#%8@$"


def _get_pixels(img: Image.Image) -> list:
    fn = getattr(img, "get_flattened_data", None)
    return list(fn() if fn else img.getdata())


def compute_subject_mask(img: Image.Image) -> list[float]:
    """
    Build a smooth portrait mask that suppresses the plain wall background
    while strictly protecting the face, hair, hand, outfit, and roses.
    """
    w, h = img.size
    rgb = _get_pixels(img)
    gray = _get_pixels(img.convert("L"))
    edges = _get_pixels(img.convert("L").filter(ImageFilter.FIND_EDGES))

    mask_vals = [255] * (w * h)
    for y in range(h):
        ny = y / max(1, h - 1)
        for x in range(w):
            nx = x / max(1, w - 1)
            idx = y * w + x
            r, g, b = rgb[idx]
            lum = gray[idx]
            edge = edges[idx]

            dx = (nx - 0.48) / 0.44
            dy = (ny - 0.56) / 0.52
            ellip_dist = math.hypot(dx, dy)

            is_warm_wall = (r > 150 and g > 125 and b > 105 and (r - b) < 70 and edge < 30)

            if ellip_dist < 0.62:
                keep = 1.0
            elif (ny < 0.22 or (nx > 0.60 and ny < 0.54)) and is_warm_wall:
                keep = 0.0
            elif is_warm_wall and ellip_dist > 0.78 and lum > 130:
                keep = 0.0
            else:
                keep = max(0.0, min(1.0, 1.32 - ellip_dist * 0.78))

            if ny < 0.04:
                keep *= ny / 0.04
            if nx < 0.06:
                keep *= max(0.0, (nx - 0.02) / 0.04)

            mask_vals[idx] = int(keep * 255)

    mask_img = Image.new("L", (w, h))
    mask_img.putdata(mask_vals)
    mask_img = mask_img.filter(ImageFilter.GaussianBlur(radius=3.2))
    return [v / 255.0 for v in _get_pixels(mask_img)]


def build_portrait_data(
    image_path: Path,
    cols: int = 200,
    aspect_ratio: float = 0.56,
    contrast: float = 1.55,
) -> dict:
    """Process an image into ASCII characters, intensities, colors, and region metadata."""
    raw = ImageOps.exif_transpose(Image.open(image_path)).convert("RGB")
    orig_w, orig_h = raw.size
    rows = max(1, int((orig_h / orig_w) * cols * aspect_ratio))

    resized = raw.resize((cols, rows), Image.Resampling.LANCZOS)
    keep_weights = compute_subject_mask(resized)

    # Color-boosted copy for optional Living Color mode
    color_img = ImageEnhance.Color(resized).enhance(1.35)
    color_img = ImageEnhance.Brightness(color_img).enhance(1.12)
    rgb_pixels = _get_pixels(color_img)

    gray = resized.convert("L")
    gray = ImageOps.autocontrast(gray, cutoff=1)
    gray = gray.filter(ImageFilter.UnsharpMask(radius=1.2, percent=175, threshold=2))
    gray = ImageEnhance.Contrast(gray).enhance(contrast)

    gray_pixels = _get_pixels(gray)
    ramp_len = len(ASCII_RAMP) - 1

    lines: list[str] = []
    intensities: list[list[int]] = []
    colors: list[list[str]] = []

    for y in range(rows):
        row_chars: list[str] = []
        row_vals: list[int] = []
        row_cols: list[str] = []
        offset = y * cols

        vy = y / max(1, rows - 1)
        bottom_fade = 1.0 if vy < 0.88 else max(0.0, 1.0 - (vy - 0.88) / 0.12)

        for x in range(cols):
            idx = offset + x
            lum = gray_pixels[idx] / 255.0
            weight = keep_weights[idx] * bottom_fade

            val = (lum ** 0.82) * weight
            if val < 0.05:
                val = 0.0

            char_idx = min(ramp_len, max(0, int(round(val * ramp_len))))
            row_chars.append(ASCII_RAMP[char_idx])
            row_vals.append(int(round(val * 255)))

            r, g, b = rgb_pixels[idx]
            row_cols.append(f"#{r:02x}{g:02x}{b:02x}")

        lines.append("".join(row_chars))
        intensities.append(row_vals)
        colors.append(row_cols)

    return {
        "cols": cols,
        "rows": rows,
        "ramp": ASCII_RAMP,
        "lines": lines,
        "intensities": intensities,
        "colors": colors,
        "faceCenter": {"x": round(cols * 0.425, 1), "y": round(rows * 0.42, 1)},
        "eyes": [
            {"cx": round(cols * 0.335, 1), "cy": round(rows * 0.432, 1), "rx": 6.5, "ry": 3.4, "angle": -0.24},
            {"cx": round(cols * 0.455, 1), "cy": round(rows * 0.372, 1), "rx": 6.5, "ry": 3.4, "angle": -0.24},
        ],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate portrait-data.js from an image.")
    parser.add_argument("image", type=Path, help="Path to input image")
    parser.add_argument("--cols", type=int, default=200, help="Grid width in characters")
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("portrait-data.js"),
        help="Output JS data file",
    )
    args = parser.parse_args()

    data = build_portrait_data(args.image, cols=args.cols)
    js_content = f"window.PORTRAIT_DATA = {json.dumps(data, separators=(',', ':'))};\n"
    args.out.write_text(js_content, encoding="utf-8")
    print(f"Generated {args.out} ({data['cols']}x{data['rows']} cells)")


if __name__ == "__main__":
    main()
