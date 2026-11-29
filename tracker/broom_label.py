"""Draw one tight box around the visible broomhead in each snapshot and save YOLO labels.

Drag with the left mouse button to draw (redraw to replace). Space or D saves what is shown
and moves on: the box, or "no broomhead" when there is no box. X also marks "no broomhead".
A goes back, R clears the box, Q or Esc quits.
Box the bristles and head body only, not the handle or person. If the head is cut off at an edge,
box only the visible part. Editing a box deletes its auto-label mask. Labels go to labels/<split>/<stem>.txt as "0 xc yc w h" (normalised);
an empty file means "reviewed, no broomhead". Frames without a .txt file are still to do.
"""

import argparse
from pathlib import Path

WINDOW = "Broomhead labels"
HERE = Path(__file__).resolve().parent
MIN_SIDE = 3  # pixels; smaller drags are treated as clicks


def to_yolo(box, width, height):
    """Pixel corners (any order) -> clamped, normalised (xc, yc, w, h), or None if degenerate."""
    x1, x2 = sorted((min(max(box[0], 0), width), min(max(box[2], 0), width)))
    y1, y2 = sorted((min(max(box[1], 0), height), min(max(box[3], 0), height)))
    if x2 - x1 < MIN_SIDE or y2 - y1 < MIN_SIDE:
        return None
    return ((x1 + x2) / 2 / width, (y1 + y2) / 2 / height, (x2 - x1) / width, (y2 - y1) / height)


def from_yolo(values, width, height):
    xc, yc, w, h = values
    return ((xc - w / 2) * width, (yc - h / 2) * height, (xc + w / 2) * width, (yc + h / 2) * height)


def read_label(path, width, height):
    """None if unlabelled, [] if marked empty, else [box]."""
    if not path.exists():
        return None
    boxes = []
    for line in path.read_text().split("\n"):
        parts = line.split()
        if len(parts) == 5 and parts[0] == "0":
            boxes.append(from_yolo(tuple(map(float, parts[1:])), width, height))
    return boxes[:1]


def write_label(path, box, width, height):
    path.parent.mkdir(parents=True, exist_ok=True)
    yolo = None if box is None else to_yolo(box, width, height)
    path.write_text("" if yolo is None else "0 " + " ".join(f"{v:.6f}" for v in yolo) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--split", choices=("train", "val"), required=True)
    parser.add_argument("--dataset", type=Path, default=HERE / "datasets" / "broomhead")
    parser.add_argument("--all", action="store_true", help="start at the first frame, not the first unlabelled one")
    parser.add_argument("--match", default="*.jpg", help='only frames matching this glob, e.g. "wa_*" (default *.jpg)')
    parser.add_argument("--list", type=Path, help="only the frames named (one stem per line) in this file")
    args = parser.parse_args()
    import cv2 as cv

    images = sorted(p for p in (args.dataset / "images" / args.split).glob(args.match) if p.suffix == ".jpg")
    if args.list is not None:
        wanted = set(args.list.read_text().split())
        images = [p for p in images if p.stem in wanted]
    if not images:
        raise SystemExit(f"No .jpg frames matching {args.match} in {args.dataset / 'images' / args.split}.")
    labels = args.dataset / "labels" / args.split
    label_of = lambda image: labels / (image.stem + ".txt")

    def drop_mask(image):
        # An auto-label mask no longer matches a hand-edited box; broom_augment.py rebuilds one from the box.
        (args.dataset / "masks" / args.split / (image.stem + ".png")).unlink(missing_ok=True)
    index = 0 if args.all else next((i for i, p in enumerate(images) if not label_of(p).exists()), 0)

    state = {"box": None, "drag": None}

    def on_mouse(event, x, y, flags, _):
        if event == cv.EVENT_LBUTTONDOWN:
            state["drag"] = (x, y)
            state["box"] = (x, y, x, y)
        elif event == cv.EVENT_MOUSEMOVE and state["drag"] is not None:
            state["box"] = (*state["drag"], x, y)
        elif event == cv.EVENT_LBUTTONUP and state["drag"] is not None:
            state["box"] = (*state["drag"], x, y)
            state["drag"] = None

    cv.namedWindow(WINDOW, cv.WINDOW_NORMAL | cv.WINDOW_KEEPRATIO)
    cv.setMouseCallback(WINDOW, on_mouse)
    loaded = None
    while 0 <= index < len(images):
        image = images[index]
        if loaded != image:
            frame = cv.imread(str(image))
            if frame is None:
                raise SystemExit(f"Could not read {image}.")
            height, width = frame.shape[:2]
            existing = read_label(label_of(image), width, height)
            state["box"] = existing[0] if existing else None
            original = state["box"]
            status = "todo" if existing is None else ("no head" if not existing else "labelled")
            done = sum(label_of(p).exists() for p in images)
            loaded = image
        view = frame.copy()
        box = state["box"]
        size = max(1.0, width / 900)  # keep text and box readable on large photos
        if box is not None:
            cv.rectangle(view, (round(box[0]), round(box[1])), (round(box[2]), round(box[3])),
                         (90, 230, 90), max(1, round(2 * size)))
        shown = "BOX - Space saves it" if box is not None else "NO HEAD - Space confirms, or drag a box"
        lines = [f"{index + 1}/{len(images)} {image.name} [{status}] | done {done}",
                 shown,
                 "Space save+next | drag box | R clear | A back | Q quit"]
        for row, line in enumerate(lines):
            origin = (8, round((22 + row * 24) * size))
            cv.putText(view, line, origin, cv.FONT_HERSHEY_SIMPLEX, 0.55 * size, (0, 0, 0), round(4 * size))
            cv.putText(view, line, origin, cv.FONT_HERSHEY_SIMPLEX, 0.55 * size, (255, 255, 255),
                       max(1, round(size)), cv.LINE_AA)
        cv.imshow(WINDOW, view)
        key = cv.waitKey(20) & 0xff
        if cv.getWindowProperty(WINDOW, cv.WND_PROP_VISIBLE) < 1:
            break
        if key in (ord(" "), ord("d"), 13):
            # Space accepts what is shown: the box, or "no broomhead" when there is none.
            if state["box"] is not None and to_yolo(state["box"], width, height) is None:
                state["box"] = None  # a click, not a drag
            write_label(label_of(image), state["box"], width, height)
            if state["box"] != original:
                drop_mask(image)
            index += 1
        elif key == ord("x"):
            write_label(label_of(image), None, width, height)
            drop_mask(image)
            index += 1
        elif key == ord("a"):
            index = max(0, index - 1)
        elif key == ord("r"):
            state["box"] = None
        elif key in (ord("q"), 27):
            break
    cv.destroyAllWindows()
    todo = [p.name for p in images if not label_of(p).exists()]
    print(f"{len(images) - len(todo)}/{len(images)} {args.split} frames labelled", flush=True)
    if todo:
        print("still to do: " + ", ".join(todo[:10]) + (" ..." if len(todo) > 10 else ""), flush=True)


if __name__ == "__main__":
    main()
