"""Save training snapshots of the broomhead from a live webcam.

Space saves the current frame, B toggles a slow burst, N starts a new take, Q or Esc quits.
Frames go to datasets/broomhead/images/<split>/ as <split>-<take>-<n>.jpg. Run once per split,
so every frame from one session lands in the same split.
"""

import argparse
from datetime import datetime
from pathlib import Path
from time import monotonic

WINDOW = "Broomhead snapshots"
HERE = Path(__file__).resolve().parent


def take_name(split):
    return f"{split}-{datetime.now():%Y%m%d-%H%M%S}"


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--camera", type=int, default=1, help="OpenCV camera index (default 1)")
    parser.add_argument("--split", choices=("train", "val"), required=True)
    parser.add_argument("--burst-fps", type=float, default=3.0,
                        help="frames per second saved while burst is on (default 3)")
    parser.add_argument("--dataset", type=Path, default=HERE / "datasets" / "broomhead")
    args = parser.parse_args()
    if not 0 < args.burst_fps <= 30:
        parser.error("burst fps must be in (0, 30]")
    return args


def main():
    args = parse_args()
    import cv2 as cv

    out = args.dataset / "images" / args.split
    out.mkdir(parents=True, exist_ok=True)
    capture = cv.VideoCapture(args.camera)
    if not capture.isOpened():
        raise SystemExit(f"Could not open camera {args.camera}.")
    capture.set(cv.CAP_PROP_BUFFERSIZE, 1)
    take, count, saved = take_name(args.split), 0, 0
    burst, next_burst, flash_until = False, 0.0, 0.0
    failures = 0
    cv.namedWindow(WINDOW, cv.WINDOW_NORMAL)
    try:
        while True:
            ok, frame = capture.read()
            if not ok:
                # Windows cameras often drop the first reads while starting up.
                failures += 1
                if failures > 60:
                    raise SystemExit(f"Could not read from camera {args.camera}. "
                                     "Close any browser tab or app using it and try again.")
                cv.waitKey(30)
                continue
            failures = 0
            now = monotonic()
            key = cv.waitKey(1) & 0xff
            save = key == ord(" ") or (burst and now >= next_burst)
            if save:
                count += 1
                saved += 1
                path = out / f"{take}-{count:04d}.jpg"
                if not cv.imwrite(str(path), frame):
                    raise SystemExit(f"Could not write {path}.")
                print(path.name, flush=True)
                next_burst = now + 1 / args.burst_fps
                flash_until = now + 0.12
            view = frame.copy()
            total = len(list(out.glob("*.jpg")))
            lines = [f"{args.split.upper()} | take {take[-6:]} | this run {saved} | split total {total}",
                     f"Space save | B burst {'ON' if burst else 'off'} | N new take | Q quit"]
            for index, line in enumerate(lines):
                origin = (8, 22 + index * 22)
                cv.putText(view, line, origin, cv.FONT_HERSHEY_SIMPLEX, 0.55, (0, 0, 0), 4)
                cv.putText(view, line, origin, cv.FONT_HERSHEY_SIMPLEX, 0.55,
                           (60, 70, 255) if burst else (255, 255, 255), 1, cv.LINE_AA)
            if now < flash_until:
                cv.rectangle(view, (0, 0), (view.shape[1] - 1, view.shape[0] - 1), (90, 230, 90), 6)
            cv.imshow(WINDOW, view)
            if key in (ord("q"), 27) or cv.getWindowProperty(WINDOW, cv.WND_PROP_VISIBLE) < 1:
                break
            if key == ord("b"):
                burst = not burst
                next_burst = now
            elif key == ord("n"):
                take, count = take_name(args.split), 0
                print(f"new take {take}", flush=True)
    finally:
        capture.release()
        cv.destroyAllWindows()
    print(f"Saved {saved} frames to {out}", flush=True)


if __name__ == "__main__":
    main()
