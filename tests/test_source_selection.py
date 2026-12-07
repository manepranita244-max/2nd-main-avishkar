import sys
import unittest
from pathlib import Path

from fastapi import HTTPException

PROJECT = Path(__file__).resolve().parents[1] / "crowd-anomaly-detection (1)" / "crowd-anomaly-detection"
sys.path.insert(0, str(PROJECT))

from backend.server import require_stream_source


class StreamSourceSelectionTests(unittest.TestCase):
    def test_missing_source_is_rejected_instead_of_defaulting_to_webcam(self):
        for source in (None, "", " ", "\n"):
            with self.subTest(source=source):
                with self.assertRaises(HTTPException) as raised:
                    require_stream_source(source)

                self.assertEqual(raised.exception.status_code, 400)

    def test_explicit_webcam_source_is_preserved(self):
        self.assertEqual(require_stream_source("0"), "0")
        self.assertEqual(require_stream_source(0), 0)

    def test_uploaded_video_source_is_preserved(self):
        source = "C:\\uploads\\video.mp4"
        self.assertEqual(require_stream_source(source), source)


if __name__ == "__main__":
    unittest.main()
