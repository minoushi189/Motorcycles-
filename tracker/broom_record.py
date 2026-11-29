"""Record training takes from the live tracker camera, at the tracker's resolution.

R starts or stops recording; each recording is one take saved as recordings/<name>-<time>.mp4.
Q or Esc quits (stopping any recording). Close the live tracker first: Windows lets only one
program use the webcam at a time. Label the takes afterwards with broom_autolabel.py.

  python broom_record.py --name still
"""

import argparse
from datetime import datetime
from pathlib import Path
from time import monotonic

WINDOW = "Broomhead recorder"
HERE = Path(__file__).resolve().parent


def frame_size(value):
    try:
        width, height = (int(part) for part in value.lower().split("x"))
    except ValueError:
        raise argparse.ArgumentTypeError("use WIDTHxHEIGHT, e.g. 1280x720") from None
    return width, height


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--camera", type=int, default=1, help="OpenCV camera index (default 1)")
    parser.add_argument("--frame-size", type=frame_size, default=(1280, 720),
                        help="camera resolution, same as the tracker (default 1280x720)")
    parser.add_argument("--name", default="take", help="take name prefix, e.g. still, exits, val")
    parser.add_argument("--out", type=Path, default=HERE / "recordings")
    args = parser.parse_args()
    import cv2 as cv

    args.out.mkdir(parents=True, exist_ok=True)
    capture = cv.VideoCapture(args.camera)
    if not capture.isOpened():
        raise SystemExit(f"Could not open camera {args.camera}.")
    capture.set(cv.CAP_PROP_FRAME_WIDTH, args.frame_size[0])
    capture.set(cv.CAP_PROP_FRAME_HEIGHT, args.frame_size[1])
    fps = capture.get(cv.CAP_PROP_FPS)
    fps = fps if 1 <= fps <= 120 else 30.0
    writer, path, started, frames, failures = None, None, 0.0, 0, 0
    cv.namedWindow(WINDOW, cv.WINDOW_NORMAL)
    try:
        while True:
            ok, frame = capture.read()
            if not ok:
                failures += 1
                if failures > 60:
                    raise SystemExit(f"Could not read from camera {args.camera}. "
                                     "Close the tracker or any app using it and try again.")
                cv.waitKey(30)
                continue
            failures = 0
            if writer is not None:
                writer.write(frame)
                frames += 1
            view = frame.copy()
            if writer is not None:
                status = f"REC {monotonic() - started:5.1f}s  {path.name}"
                cv.circle(view, (22, 24), 9, (40, 40, 240), -1)
            else:
                status = f"ready ({frame.shape[1]}x{frame.shape[0]}) - R to record a '{args.name}' take"
            for row, line in enumerate((status, "R start/stop | Q quit")):
                origin = (40 if row == 0 else 8, 30 + row * 28)
                cv.putText(view, line, origin, cv.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 0), 5)
                cv.putText(view, line, origin, cv.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2, cv.LINE_AA)
            cv.imshow(WINDOW, view)
            key = cv.waitKey(1) & 0xff
            stop = key in (ord("q"), 27) or cv.getWindowProperty(WINDOW, cv.WND_PROP_VISIBLE) < 1
            if writer is not None and (key == ord("r") or stop):
                writer.release()
                print(f"saved {path} ({frames} frames, {monotonic() - started:.1f}s)", flush=True)
                writer = None
            elif key == ord("r"):
                path = args.out / f"{args.name}-{datetime.now():%Y%m%d-%H%M%S}.mp4"
                height, width = frame.shape[:2]
                writer = cv.VideoWriter(str(path), cv.VideoWriter_fourcc(*"mp4v"), fps, (width, height))
                if not writer.isOpened():
                    raise SystemExit(f"Could not create {path}.")
                started, frames = monotonic(), 0
                print(f"recording {path.name}", flush=True)
            if stop:
                break
    finally:
        if writer is not None:
            writer.release()
        capture.release()
        cv.destroyAllWindows()


if __name__ == "__main__":
    main()
