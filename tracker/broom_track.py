"""Image-space tracking independent of OpenCV and the detector."""

from collections import deque
from dataclasses import dataclass
from math import hypot
from statistics import median


@dataclass(frozen=True)
class Box:
    x1: float
    y1: float
    x2: float
    y2: float

    @property
    def size(self):
        return self.x2 - self.x1, self.y2 - self.y1

    @property
    def center(self):
        return (self.x1 + self.x2) / 2, (self.y1 + self.y2) / 2

    @property
    def area(self):
        w, h = self.size
        return max(0, w) * max(0, h)

    def intersection(self, other):
        return Box(max(self.x1, other.x1), max(self.y1, other.y1),
                   min(self.x2, other.x2), min(self.y2, other.y2))

    def edges(self, frame):
        # Detector coordinates close to the image boundary can be clipped.
        return (self.x1 <= 2, self.y1 <= 2,
                self.x2 >= frame.x2 - 2, self.y2 >= frame.y2 - 2)

    @classmethod
    def centered(cls, x, y, w, h):
        return cls(x - w / 2, y - h / 2, x + w / 2, y + h / 2)


@dataclass(frozen=True)
class Detection:
    box: Box
    confidence: float


@dataclass(frozen=True)
class Settings:
    confidence: float = 0.45
    exit_fraction: float = 0.25
    hold: float = 0.20
    rearm_fraction: float = 0.60
    prediction_limit: float = 0.35
    velocity_window: float = 0.15


@dataclass(frozen=True)
class Estimate:
    state: str
    detection: Detection | None = None
    box: Box | None = None
    visibility: float | None = None
    velocity: float | None = None
    alert: bool = False
    new_alert: bool = False


def overlap(a, b):
    common = a.intersection(b).area
    union = a.area + b.area - common
    return common / union if union else 0.0


def partial_center(lo, hi, clipped_lo, clipped_hi, extent, predicted):
    if clipped_lo and clipped_hi:
        return predicted
    if clipped_lo:
        return hi - extent / 2
    if clipped_hi:
        return lo + extent / 2
    return (lo + hi) / 2


class Tracker:
    def __init__(self, settings=Settings()):
        self.settings = settings
        self.reset_motion()
        self.zero_x = None
        self.alert = False
        self.last_frame = None

    def reset_motion(self):
        self.box = None
        self.samples = deque()
        self.sizes = deque(maxlen=5)
        self.last_detection = None
        self.velocity = None
        self.below_since = None
        self.return_frames = 0

    def zero(self, estimate):
        if estimate.state == "detected":
            self.zero_x = estimate.box.center[0]
            return True
        return False

    def associate(self, detections, frame, predicted):
        candidates = [d for d in detections
                      if d.confidence >= self.settings.confidence and d.box.area > 0]
        if predicted is None:
            return max((d for d in candidates if not any(d.box.edges(frame))),
                       key=lambda d: d.confidence, default=None)

        expected = predicted.intersection(frame)
        scale = hypot(*predicted.size)
        px, py = predicted.center
        scored = []
        for detection in candidates:
            dx, dy = self.measure_center(detection.box, frame, predicted)
            distance = hypot(dx - px, dy - py) / scale
            iou = overlap(expected, detection.box)
            if distance <= 1.0 and (iou >= 0.05 or distance <= 0.6):
                scored.append((2 * iou - distance + 0.1 * detection.confidence, detection))
        return max(scored, key=lambda pair: pair[0])[1] if scored else None

    @staticmethod
    def measure_center(box, frame, predicted):
        if predicted is None:
            return box.center
        left, top, right, bottom = box.edges(frame)
        w, h = predicted.size
        x, y = predicted.center
        return (partial_center(box.x1, box.x2, left, right, w, x),
                partial_center(box.y1, box.y2, top, bottom, h, y))

    def update_velocity(self, now, x, y, weight):
        self.samples.append((now, x, y, weight))
        while len(self.samples) > 2 and now - self.samples[0][0] > self.settings.velocity_window:
            self.samples.popleft()
        if len(self.samples) < 2:
            return
        total = sum(w for _, _, _, w in self.samples)
        mean = sum((t - now) * w for t, _, _, w in self.samples) / total
        centered = [(t - now - mean, x, y, w) for t, x, y, w in self.samples]
        variance = sum(t * t * w for t, _, _, w in centered)
        self.velocity = (sum(t * x * w for t, x, _, w in centered) / variance,
                         sum(t * y * w for t, _, y, w in centered) / variance)

    def near_outward_edge(self, box, frame):
        if self.velocity is None:
            return False
        vx, vy = self.velocity
        w, h = box.size
        return ((vx < 0 and box.x1 <= w / 4) or
                (vx > 0 and box.x2 >= frame.x2 - w / 4) or
                (vy < 0 and box.y1 <= h / 4) or
                (vy > 0 and box.y2 >= frame.y2 - h / 4))

    def update(self, now, width, height, detections):
        dt = now - self.last_frame if self.last_frame is not None else 0.0
        if dt <= 0 or dt > max(0.5, self.settings.prediction_limit):
            self.reset_motion()
        self.last_frame = now
        frame = Box(0, 0, width, height)
        predicted = self.box
        elapsed = now - self.last_detection if self.last_detection is not None else 0
        if predicted is not None and elapsed > max(self.settings.prediction_limit, dt):
            self.reset_motion()
            predicted = None
        if predicted is not None and self.velocity is not None:
            x, y = predicted.center
            vx, vy = self.velocity
            predicted = Box.centered(x + vx * elapsed, y + vy * elapsed, *predicted.size)

        detection = self.associate(detections, frame, predicted)
        if detection is not None:
            clipped = any(detection.box.edges(frame))
            x, y = self.measure_center(detection.box, frame, predicted)
            if clipped:
                size = predicted.size
            else:
                self.sizes.append(detection.box.size)
                size = tuple(median(axis) for axis in zip(*self.sizes))
            self.box = Box.centered(x, y, *size)
            self.last_detection = now
            self.update_velocity(now, x, y, 0.35 if clipped else 1.0)
            full_box = self.box
            state = "clipped" if clipped else "detected"
        elif (predicted is not None and elapsed <= self.settings.prediction_limit
              and self.near_outward_edge(self.box, frame)):
            full_box = predicted
            state = "predicted"
        else:
            self.reset_motion()
            return Estimate("lost", alert=self.alert)

        visibility = full_box.intersection(frame).area / full_box.area
        new_alert = False
        if visibility <= self.settings.exit_fraction:
            if self.below_since is None:
                self.below_since = now
            if not self.alert and now - self.below_since >= self.settings.hold - 1e-9:
                self.alert = new_alert = True
        else:
            self.below_since = None

        if self.alert and detection is not None and visibility >= self.settings.rearm_fraction:
            self.return_frames += 1
            if self.return_frames >= 2:
                self.alert = False
                self.return_frames = 0
        else:
            self.return_frames = 0

        velocity = self.velocity[0] if self.velocity is not None else None
        return Estimate(state, detection, full_box, visibility, velocity, self.alert, new_alert)
