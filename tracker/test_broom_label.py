import tempfile
import unittest
from pathlib import Path

from broom_label import from_yolo, read_label, to_yolo, write_label


class LabelTest(unittest.TestCase):
    def test_round_trip_any_drag_direction(self):
        yolo = to_yolo((300, 200, 100, 120), 640, 480)
        self.assertEqual(yolo, (200 / 640, 160 / 480, 200 / 640, 80 / 480))
        for got, want in zip(from_yolo(yolo, 640, 480), (100, 120, 300, 200)):
            self.assertAlmostEqual(got, want)

    def test_clamps_to_visible_part_at_edge(self):
        xc, yc, w, h = to_yolo((600, 10, 700, 50), 640, 480)
        self.assertAlmostEqual(xc + w / 2, 1.0)
        self.assertAlmostEqual(w * 640, 40)

    def test_click_is_not_a_box(self):
        self.assertIsNone(to_yolo((50, 50, 51, 52), 640, 480))
        self.assertIsNone(to_yolo((-20, 10, -5, 40), 640, 480))

    def test_file_states(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "labels" / "a.txt"
            self.assertIsNone(read_label(path, 640, 480))
            write_label(path, None, 640, 480)
            self.assertEqual(path.read_text(), "")
            self.assertEqual(read_label(path, 640, 480), [])
            write_label(path, (10, 20, 110, 70), 640, 480)
            self.assertTrue(path.read_text().startswith("0 "))
            (box,) = read_label(path, 640, 480)
            for got, want in zip(box, (10, 20, 110, 70)):
                self.assertAlmostEqual(got, want, places=3)


if __name__ == "__main__":
    unittest.main()
