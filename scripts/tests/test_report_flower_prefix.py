import json
import tempfile
import unittest
from pathlib import Path

from scripts.report_flower_prefix import summarize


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
                                  configuration_fingerprint=route, requests=requests,
                                  prefix_samples=[dict(business=1, summary=2, shared=build == "release")])
                    (directory / "report.json").write_text(json.dumps(report))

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
