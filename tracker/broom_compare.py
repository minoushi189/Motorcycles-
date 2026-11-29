"""Compare broomhead models on the same held-out images, split by frame type.

Each frame is "full" (head inside the frame), "still" (a full head in a video frame that is barely
moving), "edge" (head box touches a frame edge: a partial exit) or "none" (no broomhead). At the tracker's confidence it reports, per model and type: how many heads
were found (best box IoU >= 0.5), their mean IoU, false boxes, and on "none" frames how many had a
false detection and the highest false confidence. It also prints Ultralytics mAP50 / mAP50-95.

  python broom_compare.py --model old=runs/.../best.pt --model new=runs/.../best.pt \
      --images datasets/broomhead_eval/images/val --images datasets/broomhead/images/val
"""

import argparse
import tempfile
from math import hypot
from pathlib import Path

EDGE_PX = 2
VIDEO_FPS = 29.5    # recorded takes; frames are named <take>_<frame number>
STILL_PX_S = 30     # head centre speed (px/s at 960 px wide) below which a full head counts as still
KINDS = ("still", "full", "edge", "none")


def iou(a, b):
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union > 0 else 0.0


def frame_type(box, width, height):
    if box is None:
        return "none"
    x1, y1, x2, y2 = box
    if x1 <= EDGE_PX or y1 <= EDGE_PX or x2 >= width - EDGE_PX or y2 >= height - EDGE_PX:
        return "edge"
    return "full"


def named_model(value):
    name, _, path = value.partition("=")
    if not name or not path:
        raise argparse.ArgumentTypeError("use NAME=PATH")
    return name, Path(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--model", type=named_model, action="append", required=True)
    parser.add_argument("--images", type=Path, action="append", required=True,
                        help="an images/<split> folder with a matching labels/<split> folder")
    parser.add_argument("--confidence", type=float, default=0.45)
    parser.add_argument("--imgsz", type=int, default=480)
    args = parser.parse_args()
    import cv2 as cv
    from ultralytics import YOLO

    from broom_label import read_label

    for folder in args.images:
        frames = []
        label_dir = folder.parent.parent / "labels" / folder.name
        previous = {}  # take -> (frame index, centre x, centre y, width) of the last labelled head
        for path in sorted(folder.glob("*.jpg")):
            image = cv.imread(str(path))
            height, width = image.shape[:2]
            boxes = read_label(label_dir / f"{path.stem}.txt", width, height)
            if boxes is None:
                continue
            box = boxes[0] if boxes else None
            kind = frame_type(box, width, height)
            take, _, number = path.stem.rpartition("_")
            if number.isdecimal() and box is not None:
                x, y = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
                last = previous.get(take)
                previous[take] = (int(number), x, y)
                gap = None if last is None else int(number) - last[0]
                if kind == "full" and gap and gap <= 6:
                    speed = hypot(x - last[1], y - last[2]) / gap * VIDEO_FPS * 960 / width
                    if speed < STILL_PX_S:
                        kind = "still"
            elif number.isdecimal():
                previous.pop(take, None)
            frames.append((path, image, box, kind))
        counts = {kind: sum(f[3] == kind for f in frames) for kind in KINDS}
        print(f"\n== {folder}  ({len(frames)} frames: " +
              ", ".join(f"{counts[k]} {k}" for k in KINDS) + ")")
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / "data.yaml"
            root = folder.parent.parent
            data.write_text(f"path: {root.as_posix()}\ntrain: images/{folder.name}\n"
                            f"val: images/{folder.name}\nnames:\n  0: broomhead\n")
            for name, weights in args.model:
                model = YOLO(str(weights))
                stats = {kind: {"n": 0, "hit": 0, "iou": [], "fp": 0, "fp_frames": 0, "fp_conf": 0.0}
                         for kind in KINDS}
                misses = []
                for path, image, truth, kind in frames:
                    result = model.predict(image, conf=args.confidence, imgsz=args.imgsz, verbose=False)[0]
                    preds = list(zip(result.boxes.xyxy.cpu().tolist(), result.boxes.conf.cpu().tolist()))
                    s = stats[kind]
                    s["n"] += 1
                    best = max((iou(truth, p), c) for p, c in preds) if truth and preds else (0.0, 0.0)
                    if truth is not None:
                        s["iou"].append(best[0])
                        s["hit"] += best[0] >= 0.5
                        if best[0] < 0.5:
                            misses.append(f"{path.stem}({kind}, IoU {best[0]:.2f})")
                    false = [c for p, c in preds if truth is None or iou(truth, p) < 0.5]
                    s["fp"] += len(false)
                    s["fp_frames"] += bool(false)
                    if false:
                        s["fp_conf"] = max(s["fp_conf"], max(false))
                        if truth is None:
                            misses.append(f"{path.stem}(none, false {max(false):.2f})")
                metrics = model.val(data=str(data), imgsz=args.imgsz, batch=8, device="cpu",
                                    plots=False, verbose=False, workers=0).box
                print(f"-- {name}: mAP50 {metrics.map50:.3f}  mAP50-95 {metrics.map:.3f}")
                for kind, s in stats.items():
                    if not s["n"]:
                        continue
                    if kind == "none":
                        print(f"   none : {s['fp_frames']}/{s['n']} frames with a false detection "
                              f"(max conf {s['fp_conf']:.2f})")
                    else:
                        mean = sum(s["iou"]) / len(s["iou"])
                        print(f"   {kind:5s}: found {s['hit']}/{s['n']}  mean IoU {mean:.2f}  "
                              f"false boxes {s['fp']}")
                if misses:
                    print("   misses/false: " + ", ".join(misses[:12]) + (" ..." if len(misses) > 12 else ""))


if __name__ == "__main__":
    main()
