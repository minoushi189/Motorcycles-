import unittest

from broom_camera import VideoClock
from broom_track import Box, Detection, Tracker


FRAME = Box(0, 0, 320, 180)


def detect(x, y=90, w=80, h=36, confidence=0.9):
    box = Box.centered(x, y, w, h).intersection(FRAME)
    return [Detection(box, confidence)] if box.area else []


class TrackingTest(unittest.TestCase):
    def setUp(self):
        self.tracker = Tracker()

    def update(self, t, detections):
        return self.tracker.update(t, 320, 180, detections)

    def test_signed_velocity_zero_and_association(self):
        start = self.update(0, detect(130))
        self.assertTrue(self.tracker.zero(start))
        self.assertEqual(self.tracker.zero_x, 130)
        for t, x in [(0.04, 138), (0.10, 150), (0.15, 160)]:
            result = self.update(t, detect(x) + detect(269, confidence=0.99))
            self.assertAlmostEqual(result.velocity, 200)
            self.assertEqual(result.box.center[0] - self.tracker.zero_x, x - 130)
        for t, x in [(0.20, 150), (0.25, 140), (0.30, 130), (0.40, 110)]:
            result = self.update(t, detect(x))
        self.assertAlmostEqual(result.velocity, -200)

    def test_clipped_boxes_keep_adaptive_full_size(self):
        for i, x in enumerate([185, 200, 215, 230, 245, 260]):
            self.update(i / 20, detect(x, w=100))
        result = self.update(0.30, detect(305, w=100))
        self.assertEqual(result.state, "clipped")
        self.assertEqual(result.box.size, (100, 36))
        self.assertEqual(result.box.center[0], 305)
        self.assertAlmostEqual(result.visibility, 0.65)
        self.assertFalse(result.alert)
        for i in range(7, 14):
            result = self.update(i / 20, detect(305, w=100))
            self.assertFalse(result.alert)

    def test_exit_prediction_latch_reentry_and_second_exit(self):
        def approach_right(start):
            for i, x in enumerate([250, 270, 290, 310, 330, 340]):
                result = self.update(start + i * 0.05, detect(x))
                self.assertFalse(result.alert)
                self.assertLessEqual(result.visibility, 1)
            self.assertAlmostEqual(result.visibility, 0.25)

        approach_right(0)
        for t in (0.30, 0.35, 0.40):
            result = self.update(t, [])
            self.assertEqual(result.state, "predicted")
            self.assertGreater(result.velocity, 0)
            self.assertFalse(result.alert)
        result = self.update(0.45, [])
        self.assertTrue(result.new_alert)
        for t in (0.50, 0.55, 0.60, 0.65, 0.70):
            result = self.update(t, [])
            self.assertTrue(result.alert)
            self.assertFalse(result.new_alert)
        self.assertEqual(result.state, "lost")
        self.assertIsNone(result.velocity)
        self.assertTrue(self.update(0.75, detect(250)).alert)
        self.assertFalse(self.update(0.80, detect(250)).alert)
        approach_right(0.85)
        for t in (1.15, 1.20, 1.25, 1.30):
            result = self.update(t, [])
        self.assertTrue(result.new_alert)

    def test_short_left_exit_does_not_trigger(self):
        for i, x in enumerate([90, 60, 30, 0, -20, 0, 30]):
            result = self.update(i * 0.05, detect(x))
            self.assertFalse(result.alert)
            if x == -20:
                self.assertEqual(result.visibility, 0.25)
                self.assertLess(result.velocity, 0)

    def test_middle_gap_and_reacquisition(self):
        self.update(0, detect(100))
        self.update(0.05, detect(120))
        result = self.update(0.10, detect(140, confidence=0.1))
        self.assertEqual(result.state, "lost")
        self.assertIsNone(result.velocity)
        self.assertFalse(result.alert)
        result = self.update(0.15, detect(240))
        self.assertEqual(result.state, "detected")
        self.assertIsNone(result.velocity)
        self.assertAlmostEqual(self.update(0.20, detect(245)).velocity, 100)

    def test_video_timestamps_take_priority_over_nominal_fps(self):
        clock = VideoClock(25)
        self.assertEqual(clock.timestamp(0), 0)
        self.assertEqual(clock.timestamp(35), 0.035)
        self.assertEqual(clock.timestamp(102), 0.102)
        self.assertAlmostEqual(clock.timestamp(0), 0.142)


if __name__ == "__main__":
    unittest.main()
