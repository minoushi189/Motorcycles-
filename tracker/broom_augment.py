"""Offline augmentation for the broomhead training split (validation and eval sets are never touched).

For each labelled training frame this writes variants named <stem>_aug<k> next to the source, in the
same split: random rotation, scale and shift; sometimes a crop that pushes the head partly out of a
side of the frame (a partial exit); sometimes cut-out rectangles that remove parts of the image;
Gaussian noise on the background; brightness/contrast jitter, optional blue/purple/pink colour
gels (--tint-prob) and occasional blur. Every box is
recomputed ("relabelled") from the transformed head mask, so it stays tight to the visible head.
Frames whose box was drawn by hand get a mask from the head colour inside the box (or the box itself).

--copies sets variants per frame; --boost PREFIX=N gives frames whose name starts with PREFIX N
variants instead (e.g. a small batch of new photos). For video takes it also writes --negatives empty
frames from the take's median background. Re-running replaces all previous output.
Ultralytics adds flips, HSV jitter and mosaic on top of this during training.
"""

import argparse
from pathlib import Path

HERE = Path(__file__).resolve().parent
FILL = (114, 114, 114)  # same border grey as Ultralytics
MIN_HEAD_PX = 40        # fewer visible head pixels than this and the frame is labelled empty
VIDEO_TAKE_MIN = 20     # frames needed before a take is treated as video with a stable background


def mask_from_box(cv, np, image, box):
    """Head mask for a hand-drawn box: broom colour inside the box, else the whole box."""
    from broom_autolabel import ANY_HIGH, ANY_LOW
    height, width = image.shape[:2]
    x1, y1, x2, y2 = (int(round(v)) for v in box)
    x1, y1, x2, y2 = max(0, x1), max(0, y1), min(width, x2), min(height, y2)
    mask = np.zeros((height, width), np.uint8)
    inside = cv.inRange(cv.cvtColor(image[y1:y2, x1:x2], cv.COLOR_BGR2HSV), ANY_LOW, ANY_HIGH)
    inside = cv.morphologyEx(inside, cv.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    if inside.mean() / 255 < 0.15:
        inside[:] = 255  # colour does not explain the box (lighting, dark head): trust the box
    mask[y1:y2, x1:x2] = inside
    return mask


def geometric(cv, rng, image, mask, max_degrees):
    height, width = image.shape[:2]
    matrix = cv.getRotationMatrix2D((width / 2, height / 2), rng.uniform(-max_degrees, max_degrees),
                                    rng.uniform(0.8, 1.2))
    matrix[:, 2] += rng.uniform(-0.06, 0.06, 2) * (width, height)
    image = cv.warpAffine(image, matrix, (width, height), flags=cv.INTER_LINEAR,
                          borderMode=cv.BORDER_CONSTANT, borderValue=FILL)
    if mask is not None:
        mask = cv.warpAffine(mask, matrix, (width, height), flags=cv.INTER_NEAREST,
                             borderMode=cv.BORDER_CONSTANT, borderValue=0)
    return image, mask


def exit_crop(cv, np, rng, image, mask):
    """Zoom into a window whose left or right edge cuts through the head (15-70% stays visible)."""
    ys, xs = np.nonzero(mask)
    if len(xs) < MIN_HEAD_PX:
        return image, mask
    height, width = image.shape[:2]
    x1, x2, y1, y2 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    for _ in range(10):
        factor = rng.uniform(0.55, 0.85)
        cw, ch = int(width * factor), int(height * factor)
        visible = rng.uniform(0.15, 0.7) * (x2 - x1)
        left = x1 + visible - cw if rng.random() < 0.5 else x2 - visible
        left = int(round(left))
        top = int(rng.uniform(max(0, y2 - ch), min(y1, height - ch) + 1)) if y2 - y1 < ch else None
        if top is None or left < 0 or left + cw > width:
            continue
        window = (slice(top, top + ch), slice(left, left + cw))
        if np.count_nonzero(mask[window]) < MIN_HEAD_PX:
            continue
        image = cv.resize(image[window], (width, height), interpolation=cv.INTER_LINEAR)
        mask = cv.resize(mask[window], (width, height), interpolation=cv.INTER_NEAREST)
        return image, mask
    return image, mask


def fill_colour(cv, np, rng):
    """A random solid colour that is no broom's colour, so patches never teach 'broom colour = background'."""
    from broom_autolabel import ANY_HIGH, ANY_LOW
    while True:
        colour = rng.integers(0, 256, 3).astype(np.uint8)
        h, s, v = cv.cvtColor(colour.reshape(1, 1, 3), cv.COLOR_BGR2HSV)[0, 0]
        if not (ANY_LOW[0] - 6 <= h <= ANY_HIGH[0] + 6 and s >= 60 and v >= 30):
            return colour


def cutout(cv, np, rng, image, mask):
    """Blank out 1-3 rectangles; any one may hide at most 60% of the head that is still visible."""
    height, width = image.shape[:2]
    image = image.copy()
    mask = None if mask is None else mask.copy()
    for _ in range(int(rng.integers(1, 4))):
        w = int(width * rng.uniform(0.08, 0.3))
        h = int(height * rng.uniform(0.08, 0.3))
        x, y = int(rng.integers(0, width - w)), int(rng.integers(0, height - h))
        if mask is not None:
            before = np.count_nonzero(mask)
            hidden = np.count_nonzero(mask[y:y + h, x:x + w])
            if before and hidden > 0.6 * before:
                continue
        if rng.random() < 0.5:
            image[y:y + h, x:x + w] = fill_colour(cv, np, rng)
        else:
            image[y:y + h, x:x + w] = rng.integers(0, 256, (h, w, 3))
        if mask is not None:
            mask[y:y + h, x:x + w] = 0
    return image, mask


def background_noise(cv, np, rng, image, mask):
    sigma = rng.uniform(6, 25)
    noise = rng.normal(0, sigma, image.shape).astype(np.float32)
    if mask is not None:
        keep = cv.dilate(mask, np.ones((7, 7), np.uint8)) > 0
        noise[keep] = 0
    return np.clip(image.astype(np.float32) + noise, 0, 255).astype(np.uint8)


# Colour gels (BGR) laid over a whole frame, as if seen through coloured lighting or a filter.
TINTS = {"blue": (255, 110, 40), "purple": (210, 60, 170), "pink": (190, 120, 255)}


def tint(np, rng, image):
    """Multiply by a blue, purple or pink gel at 20-60% strength."""
    colour = np.array(list(TINTS.values())[int(rng.integers(len(TINTS)))], np.float32) / 255
    strength = rng.uniform(0.2, 0.6)
    gain = 1 - strength + strength * colour
    return np.clip(image.astype(np.float32) * gain, 0, 255).astype(np.uint8)


def augment(cv, np, rng, image, mask, max_degrees, tint_prob=0.0):
    image, mask = geometric(cv, rng, image, mask, max_degrees)
    if mask is not None and rng.random() < 0.3:
        image, mask = exit_crop(cv, np, rng, image, mask)
    if rng.random() < 0.5:
        image, mask = cutout(cv, np, rng, image, mask)
    image = background_noise(cv, np, rng, image, mask)
    image = cv.convertScaleAbs(image, alpha=rng.uniform(0.75, 1.25), beta=rng.uniform(-25, 25))
    if rng.random() < tint_prob:
        image = tint(np, rng, image)
    if rng.random() < 0.3:
        image = cv.GaussianBlur(image, (0, 0), rng.uniform(0.6, 1.4))
    return image, mask


def boost(value):
    prefix, _, count = value.partition("=")
    if not prefix or not count.isdecimal():
        raise argparse.ArgumentTypeError("use PREFIX=N, e.g. wa_=12")
    return prefix, int(count)


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--copies", type=int, default=1, help="augmented variants per frame (default 1)")
    parser.add_argument("--boost", type=boost, action="append", default=[],
                        help="PREFIX=N: N variants for frames whose name starts with PREFIX")
    parser.add_argument("--empty-copies", type=int,
                        help="cap on variants of frames with no broomhead (default: no cap)")
    parser.add_argument("--negatives", type=int, default=15, help="empty background frames per video take")
    parser.add_argument("--degrees", type=float, default=12.0, help="max rotation (default 12)")
    parser.add_argument("--tint-prob", type=float, default=0.0,
                        help="share of variants seen through a blue/purple/pink gel (default 0)")
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--dataset", type=Path, default=HERE / "datasets" / "broomhead")
    args = parser.parse_args()
    import cv2 as cv
    import numpy as np

    from broom_label import read_label, write_label

    rng = np.random.default_rng(args.seed)
    images = args.dataset / "images" / "train"
    labels = args.dataset / "labels" / "train"
    masks = args.dataset / "masks" / "train"
    for old in [*images.glob("*_aug*.jpg"), *images.glob("bg_*.jpg"),
                *labels.glob("*_aug*.txt"), *labels.glob("bg_*.txt")]:
        old.unlink()
    originals = sorted(images.glob("*.jpg"))
    if not originals:
        raise SystemExit(f"No training frames in {images}; run broom_autolabel.py first.")
    written = boxed = rebuilt = 0
    by_take = {}
    for path in originals:
        label = labels / f"{path.stem}.txt"
        if not label.exists():
            continue  # not reviewed yet
        image = cv.imread(str(path))
        height, width = image.shape[:2]
        boxes = read_label(label, width, height)
        mask_path = masks / f"{path.stem}.png"
        mask = cv.imread(str(mask_path), cv.IMREAD_GRAYSCALE) if mask_path.exists() else None
        if boxes and mask is None:
            mask = mask_from_box(cv, np, image, boxes[0])
            rebuilt += 1
        elif not boxes:
            mask = None
        head = np.zeros((height, width), bool) if mask is None else \
            cv.dilate(mask, np.ones((25, 25), np.uint8)) > 0
        by_take.setdefault(path.stem.rsplit("_", 1)[0], []).append((image, head))
        copies = next((n for prefix, n in args.boost if path.stem.startswith(prefix)), args.copies)
        if not boxes and args.empty_copies is not None:
            copies = min(copies, args.empty_copies)  # keep heads in the majority
        for k in range(copies):
            out, warped = augment(cv, np, rng, image, mask, args.degrees, args.tint_prob)
            box = None
            if warped is not None:
                ys, xs = np.nonzero(warped)
                if len(xs) >= MIN_HEAD_PX:
                    box = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
            stem = f"{path.stem}_aug{k}"
            cv.imwrite(str(images / f"{stem}.jpg"), out, [cv.IMWRITE_JPEG_QUALITY, 92])
            write_label(labels / f"{stem}.txt", box, width, height)
            written += 1
            boxed += box is not None
    negatives = 0
    for take, frames in by_take.items():
        if len(frames) < VIDEO_TAKE_MIN or len({f.shape for f, _ in frames}) != 1:
            continue  # separate photos, not a fixed-camera video: no shared background
        # Per-pixel median of the scene with the head (and its blur) masked out.
        sample = frames[::max(1, len(frames) // 40)]
        stack = np.stack([f for f, _ in sample]).astype(np.float32)
        stack[np.stack([h for _, h in sample])] = np.nan
        background = np.nanmedian(stack, axis=0)
        if np.isnan(background).any():
            continue  # some pixel always had the head on it: no clean background for this take
        background = background.astype(np.uint8)
        height, width = background.shape[:2]
        for k in range(args.negatives):
            out, _ = augment(cv, np, rng, background, None, args.degrees, args.tint_prob)
            stem = f"bg_{take}_{k:02d}"
            cv.imwrite(str(images / f"{stem}.jpg"), out, [cv.IMWRITE_JPEG_QUALITY, 92])
            write_label(labels / f"{stem}.txt", None, width, height)
            negatives += 1
    print(f"{len(originals)} originals -> {written} augmented ({boxed} with a head; "
          f"{rebuilt} masks rebuilt from boxes) + {negatives} background negatives", flush=True)


if __name__ == "__main__":
    main()
