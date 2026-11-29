"""Run the broomhead detector on a USB webcam or a local video."""

import argparse
from datetime import datetime, timezone
from math import ceil, isfinite
from pathlib import Path
from time import monotonic

from broom_track import Box, Detection, Settings, Tracker


WINDOW = "Broomhead tracker"
ALERT = "Broomhead out of view"


class VideoClock:
    """Prefer decoder timestamps, with a nominal FPS fallback for missing PTS."""

    def __init__(self, fps):
        self.step = 1 / fps if isfinite(fps) and fps > 0 else None
        self.last = None

    def timestamp(self, milliseconds):
        now = milliseconds / 1000
        if not isfinite(now) or now < 0 or (self.last is not None and now <= self.last):
            if self.step is None:
                raise RuntimeError("Video exposes neither usable timestamps nor nominal FPS.")
            now = 0.0 if self.last is None else self.last + self.step
        self.last = now
        return now


def draw_box(cv, image, box, color, thickness):
    cv.rectangle(image, (round(box.x1), round(box.y1)),
                 (round(box.x2), round(box.y2)), color, thickness)


def draw_preview(cv, image, estimate, tracker, distance):
    yellow = (0, 225, 255)
    if tracker.zero_x is not None:
        x = round(tracker.zero_x)
        cv.line(image, (x, 0), (x, image.shape[0] - 1), (240, 170, 45), 1)
        cv.putText(image, "x0", (x + 3, image.shape[0] - 12),
                   cv.FONT_HERSHEY_SIMPLEX, 0.5, (240, 170, 45), 1)
    if estimate.detection is not None:
        draw_box(cv, image, estimate.detection.box, (90, 230, 90), 4)
    displacement = "--"
    visibility = "--"
    if estimate.box is not None:
        draw_box(cv, image, estimate.box, yellow, 1)
        x, y = estimate.box.center
        cv.circle(image, (round(x), round(y)), 3, yellow, -1)
        if tracker.zero_x is not None:
            displacement = f"{x - tracker.zero_x:+.1f} px"
        visibility = f"{estimate.visibility:.0%}"
    velocity = "--" if estimate.velocity is None else f"{estimate.velocity:+.1f} px/s"
    line = f"{estimate.state} | visible {visibility}"
    if estimate.detection is not None:
        line += f" | YOLO {estimate.detection.confidence:.2f}"
    lines = [line, f"dx {displacement} | vx {velocity}", "Z zero | Q quit"]
    if distance is not None:
        lines[2] += f" | start {distance:g} m"
    if estimate.alert:
        lines.append(ALERT)
    for index, line in enumerate(lines):
        origin = (8, 22 + index * 22)
        color = (60, 70, 255) if line == ALERT else (255, 255, 255)
        cv.putText(image, line, origin, cv.FONT_HERSHEY_SIMPLEX, 0.55, (0, 0, 0), 4)
        cv.putText(image, line, origin, cv.FONT_HERSHEY_SIMPLEX, 0.55, color, 1, cv.LINE_AA)


def camera_source(value):
    if value.isdecimal():
        return int(value)
    if Path(value).is_absolute() and Path(value).is_char_device():
        return value
    raise argparse.ArgumentTypeError("use a nonnegative camera index or an existing camera device path")


def frame_size(value):
    try:
        width, height = (int(part) for part in value.lower().split("x"))
    except ValueError:
        raise argparse.ArgumentTypeError("use WIDTHxHEIGHT, e.g. 1280x720") from None
    if width <= 0 or height <= 0:
        raise argparse.ArgumentTypeError("width and height must be positive")
    return width, height


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    sources = parser.add_mutually_exclusive_group()
    sources.add_argument("--camera", type=camera_source, default=0,
                         help="USB camera index (default 0) or a Linux device path")
    sources.add_argument("--video", type=Path, help="local prerecorded video")
    parser.add_argument("--weights", required=True, type=Path, help="trained broomhead .pt file")
    parser.add_argument("--device", help="Ultralytics device, e.g. cpu or 0")
    parser.add_argument("--imgsz", type=int, default=640, help="YOLO inference image size")
    parser.add_argument("--frame-size", type=frame_size,
                        help="request a webcam resolution, e.g. 1280x720 to match 16:9 training footage")
    parser.add_argument("--start-distance-m", type=float, help="record the measured setup distance")
    defaults = Settings()
    parser.add_argument("--confidence", type=float, default=defaults.confidence)
    parser.add_argument("--exit-fraction", type=float, default=defaults.exit_fraction)
    parser.add_argument("--hold-ms", type=float, default=defaults.hold * 1000)
    parser.add_argument("--rearm-fraction", type=float, default=defaults.rearm_fraction)
    parser.add_argument("--prediction-ms", type=float, default=defaults.prediction_limit * 1000)
    parser.add_argument("--velocity-window-ms", type=float, default=defaults.velocity_window * 1000)
    args = parser.parse_args()
    if not args.weights.is_file():
        parser.error("weights file does not exist")
    if args.video is not None and not args.video.is_file():
        parser.error("video file does not exist")
    if not 0 < args.confidence <= 1 or not 0 <= args.exit_fraction < args.rearm_fraction <= 1:
        parser.error("require 0 < confidence <= 1 and 0 <= exit fraction < re-arm fraction <= 1")
    durations = (args.hold_ms, args.prediction_ms, args.velocity_window_ms)
    if any(not isfinite(value) or value <= 0 for value in durations):
        parser.error("all durations must be finite and positive")
    if args.start_distance_m is not None and not 0 < args.start_distance_m < float("inf"):
        parser.error("starting distance must be finite and positive")
    if args.imgsz <= 0:
        parser.error("image size must be positive")
    return args


def run(args):
    try:
        import cv2 as cv
        from ultralytics import YOLO
    except ImportError as error:
        raise RuntimeError("Install dependencies with pip install -r requirements.txt") from error

    model = YOLO(str(args.weights))
    if model.task != "detect" or model.names != {0: "broomhead"}:
        raise RuntimeError("Weights must have exactly one detection class named broomhead.")

    live = args.video is None
    source = args.camera if live else str(args.video)
    capture = cv.VideoCapture(source)
    settings = Settings(args.confidence, args.exit_fraction, args.hold_ms / 1000,
                        args.rearm_fraction, args.prediction_ms / 1000,
                        args.velocity_window_ms / 1000)
    tracker = Tracker(settings)
    try:
        if not capture.isOpened():
            raise RuntimeError(f"Could not open {source!r}.")
        if live:
            capture.set(cv.CAP_PROP_BUFFERSIZE, 1)
            if args.frame_size is not None:
                capture.set(cv.CAP_PROP_FRAME_WIDTH, args.frame_size[0])
                capture.set(cv.CAP_PROP_FRAME_HEIGHT, args.frame_size[1])
                print(f"Camera resolution {capture.get(cv.CAP_PROP_FRAME_WIDTH):.0f}x"
                      f"{capture.get(cv.CAP_PROP_FRAME_HEIGHT):.0f}", flush=True)
        clock = VideoClock(capture.get(cv.CAP_PROP_FPS))
        cv.namedWindow(WINDOW, cv.WINDOW_NORMAL)
        first_frame = True
        playback_start = None
        while capture.grab():
            # Sample the host capture clock before decoding or running inference.
            captured = monotonic()
            wall_time = datetime.now(timezone.utc) if live else None
            ok, frame = capture.retrieve()
            if not ok:
                raise RuntimeError(f"Could not decode a frame from {source!r}.")
            now = captured if live else clock.timestamp(capture.get(cv.CAP_PROP_POS_MSEC))
            result = model.predict(frame, conf=args.confidence, imgsz=args.imgsz,
                                   device=args.device, verbose=False)[0]
            detections = [Detection(Box(*coords), score) for coords, score in
                          zip(result.boxes.xyxy.cpu().tolist(), result.boxes.conf.cpu().tolist())]
            height, width = frame.shape[:2]
            estimate = tracker.update(now, width, height, detections)
            if estimate.new_alert:
                stamp = wall_time.isoformat(timespec="milliseconds") if live else f"video +{now:.3f}s"
                print(f"[{stamp}] {ALERT}", flush=True)
            draw_preview(cv, frame, estimate, tracker, args.start_distance_m)
            if first_frame and not live:
                cv.putText(frame, "Press a key to play", (8, height - 12),
                           cv.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 2)
            cv.imshow(WINDOW, frame)
            if first_frame and not live:
                # Let the operator zero on the starting pose before playback.
                while cv.getWindowProperty(WINDOW, cv.WND_PROP_VISIBLE) >= 1:
                    key = cv.waitKey(30) & 0xff
                    if key != 255:
                        break
                else:
                    break
            else:
                delay = 1
                if playback_start is not None:
                    delay = max(1, min(100, ceil((playback_start + now - monotonic()) * 1000)))
                key = cv.waitKey(delay) & 0xff
            if first_frame and not live:
                playback_start = monotonic() - now
            first_frame = False
            if key in (ord("q"), 27) or cv.getWindowProperty(WINDOW, cv.WND_PROP_VISIBLE) < 1:
                break
            if key == ord("z") and not tracker.zero(estimate):
                print("Zero requires a fully visible broomhead.", flush=True)
        else:
            if live or first_frame:
                raise RuntimeError(f"Frame capture ended unexpectedly for {source!r}.")
    finally:
        capture.release()
        cv.destroyAllWindows()


if __name__ == "__main__":
    try:
        run(parse_args())
    except RuntimeError as error:
        raise SystemExit(str(error)) from error
