"""Auto-label the green broomhead in recorded videos by colour, for YOLO training.

For each video: sample every Nth frame, resize, threshold the broom's green-teal in HSV, remove
green that is there in almost every frame (cushions, posters), open the mask to drop the thin handle, and box the
largest remaining blob. The last --val-fraction of each video becomes validation, with a --gap
of skipped frames so near-identical neighbours never sit on both sides of the split. With
--split train or --split val the whole video goes to that split (use val for a held-out take).

Writes images/<split>/<take>_<frame>.jpg, labels/<split>/... .txt (empty = no head) and
masks/<split>/... .png (used by broom_augment.py). Check the result with broom_label.py --all.
"""

import argparse
from pathlib import Path

HERE = Path(__file__).resolve().parent
# OpenCV HSV: hue 0..179. Measured on the green-teal broomhead: hue ~80-100, saturation ~190.
# Colour profiles, (low, high) in OpenCV HSV. teal: the first broom (videos of 2026-11-28).
# lime: the second broom, lime-green bristles (hue ~42-65) on a teal body (~75-90).
BROOMS = {"teal": ((74, 100, 35), (100, 255, 255)),
          "lime": ((38, 50, 18), (100, 255, 255))}
HSV_LOW, HSV_HIGH = BROOMS["teal"]
# Union of every profile: augmentation uses it to rebuild masks and to keep patches off broom colours.
ANY_LOW = tuple(min(low[i] for low, _ in BROOMS.values()) for i in range(3))
ANY_HIGH = tuple(max(high[i] for _, high in BROOMS.values()) for i in range(3))


def head_mask(cv, np, frame, static, low=HSV_LOW, high=HSV_HIGH):
    hsv = cv.cvtColor(frame, cv.COLOR_BGR2HSV)
    mask = cv.inRange(hsv, low, high)
    mask[static] = 0
    width = frame.shape[1]
    k_open = max(3, round(width / 96)) | 1      # ~10 px at 960: wider than the handle
    k_close = max(3, round(width / 64)) | 1     # joins bristle clumps split by blur
    mask = cv.morphologyEx(mask, cv.MORPH_OPEN, cv.getStructuringElement(cv.MORPH_ELLIPSE, (k_open, k_open)))
    mask = cv.morphologyEx(mask, cv.MORPH_CLOSE, cv.getStructuringElement(cv.MORPH_ELLIPSE, (k_close, k_close)))
    count, labels, stats, _ = cv.connectedComponentsWithStats(mask, connectivity=8)
    if count <= 1:
        return None
    best = 1 + int(np.argmax(stats[1:, cv.CC_STAT_AREA]))
    min_area = (width / 960) ** 2 * 600
    if stats[best, cv.CC_STAT_AREA] < min_area:
        return None
    # A shadowed stripe across the bristles can split one head into nearby pieces: merge them.
    reach = width * 0.05
    x, y, w, h = stats[best, :4]
    keep = [best]
    for other in range(1, count):
        ox, oy, ow, oh, area = stats[other]
        if other == best or area < stats[best, cv.CC_STAT_AREA] * 0.1:
            continue
        dx = max(0, ox - (x + w), x - (ox + ow))
        dy = max(0, oy - (y + h), y - (oy + oh))
        if max(dx, dy) <= reach:
            keep.append(other)
    return np.isin(labels, keep).astype(np.uint8) * 255


def mask_box(np, mask):
    ys, xs = np.nonzero(mask)
    if len(xs) == 0:
        return None
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("videos", nargs="+", type=Path)
    parser.add_argument("--every", type=int, default=3, help="keep every Nth frame (default 3)")
    parser.add_argument("--width", type=int, default=960, help="saved frame width (default 960)")
    parser.add_argument("--val-fraction", type=float, default=0.2)
    parser.add_argument("--gap", type=int, default=30, help="frames skipped at the split (default 30)")
    parser.add_argument("--split", choices=("auto", "train", "val"), default="auto",
                        help="auto: last --val-fraction of each video is val; train/val: whole video")
    parser.add_argument("--static-fraction", type=float, default=0.8,
                        help="broom-coloured in more than this share of frames = scenery (default 0.8)")
    parser.add_argument("--broom", choices=sorted(BROOMS), default="teal",
                        help="colour profile of the broom in these videos (default teal)")
    parser.add_argument("--dataset", type=Path, default=HERE / "datasets" / "broomhead")
    args = parser.parse_args()
    low, high = BROOMS[args.broom]
    import cv2 as cv
    import numpy as np

    from broom_label import write_label

    totals = {"train": [0, 0], "val": [0, 0]}
    for video in args.videos:
        capture = cv.VideoCapture(str(video))
        if not capture.isOpened():
            raise SystemExit(f"Could not open {video}.")
        frames = []
        index = 0
        while True:
            ok = capture.grab()
            if not ok:
                break
            if index % args.every == 0:
                ok, frame = capture.retrieve()
                if not ok:
                    raise SystemExit(f"Could not decode frame {index} of {video}.")
                height = round(frame.shape[0] * args.width / frame.shape[1])
                frames.append((index, cv.resize(frame, (args.width, height), interpolation=cv.INTER_AREA)))
            index += 1
        capture.release()
        if not frames:
            raise SystemExit(f"No frames in {video}.")
        # Pixels that are broom-coloured in most frames are scenery, not the moving head.
        hits = sum((cv.inRange(cv.cvtColor(f, cv.COLOR_BGR2HSV), low, high) > 0).astype(np.uint16)
                   for _, f in frames)
        # Kept high so a head held still in one place for part of a take is not mistaken for scenery.
        static = cv.dilate((hits > len(frames) * args.static_fraction).astype(np.uint8),
                           np.ones((9, 9), np.uint8)) > 0
        split_at = index * (1 - args.val_fraction) if args.split == "auto" else None
        take = video.stem.removeprefix("WIN_").removesuffix("_Pro")
        for frame_index, frame in frames:
            if split_at is None:
                split = args.split
            elif split_at - args.gap <= frame_index < split_at:
                continue
            else:
                split = "val" if frame_index >= split_at else "train"
            stem = f"{take}_{frame_index:04d}"
            mask = head_mask(cv, np, frame, static, low, high)
            height, width = frame.shape[:2]
            for sub in ("images", "labels", "masks"):
                (args.dataset / sub / split).mkdir(parents=True, exist_ok=True)
            cv.imwrite(str(args.dataset / "images" / split / f"{stem}.jpg"), frame, [cv.IMWRITE_JPEG_QUALITY, 92])
            box = None if mask is None else mask_box(np, mask)
            write_label(args.dataset / "labels" / split / f"{stem}.txt", box, width, height)
            if mask is not None:
                cv.imwrite(str(args.dataset / "masks" / split / f"{stem}.png"), mask)
            totals[split][0] += 1
            totals[split][1] += box is not None
        print(f"{video.name}: {len(frames)} sampled, static green px {int(static.sum())}", flush=True)
    for split, (count, boxed) in totals.items():
        print(f"{split}: {count} frames, {boxed} with a broomhead, {count - boxed} background", flush=True)


if __name__ == "__main__":
    main()
