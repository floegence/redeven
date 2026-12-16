import json
import tempfile
import unittest
from pathlib import Path

from scripts.report_flower_prefix import report_matrix, summarize


class PrefixReportTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        for route in ("DeepSeek", "magpie"):
            for build in ("release", "baseline"):
                for number in range(1, 4):
                    case = f"manual_{number}"
                    directory = self.root / build / route / case
                    directory.mkdir(parents=True)
                    requests = [dict(Index=index, Kind=kind, HTTPStatus=200, InputTokens=15,
                                     OutputTokens=2, ReasoningTokens=0, Reasoning=None,
                                     native_cache_read=None, ElapsedMS=1, MaxOutputTokens=20)
                                for index, kind in enumerate(("main", "main", "summary", "main", "main"))]
                    report = dict(passed=True, scenario=case, local_tools_only_fixture=True,
                                  configuration_fingerprint=route, requests=requests, window=50000,
                                  prefix_samples=[dict(business=1, summary=2, shared=build == "release")])
                    (directory / "report.json").write_text(json.dumps(report))

    def test_distinguishes_protected_prefix_from_wire_controls(self):
        path = self.root / "release/magpie/manual_1/report.json"
        data = json.loads(path.read_text())
        data["prefix_samples"][0].update(shared=False, history_shared=True, first_wire_difference="reasoning")
        path.write_text(json.dumps(data))
        paired = summarize(self.root)
        samples = paired["routes"]["magpie"]["release"]["samples"]
        self.assertTrue(samples[0]["history_shared"])
        self.assertFalse(samples[0]["shared"])
        self.assertIsNone(samples[1]["history_shared"])
        report_matrix(self.root, paired)
        matrix = (self.root / "matrix.md").read_text()
        self.assertIn("| PASS | 1/1 | 0/1 | reasoning |", matrix)
        self.assertIn("| release | 1 | True | False | 15 | unknown |", matrix)

    def test_comparison_requires_matching_route_settings_and_complete_evidence(self):
        results = summarize(self.root)["routes"]
        self.assertIsNone(results["magpie"]["release"]["medians"]["summary"]["cache_read"])
        sample = self.root / "release/magpie/manual_3/report.json"
        original = json.loads(sample.read_text())
        for change in ({"scenario": "manual_2"}, {"local_tools_only_fixture": False},
                       {"configuration_fingerprint": "changed"}, {"configuration_fingerprint": ""},
                       {"prefix_samples": []}, {"prefix_samples": [dict(business=0, summary=2, shared=True)]}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                sample.write_text(json.dumps(original | change))
                summarize(self.root)
