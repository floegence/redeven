import json
import statistics
import sys
from pathlib import Path


def prefix_samples(report):
    samples = report["prefix_samples"]
    summaries = [r["Index"] for r in report["requests"] if r["Kind"] == "summary" and not r.get("injected")]
    if [sample["summary"] for sample in samples] != summaries:
        raise ValueError("Missing per-request prefix evidence")
    return samples


def metrics(request):
    return {"input": request["InputTokens"], "output": request["OutputTokens"],
            "cache_read": request["native_cache_read"], "reasoning": request["ReasoningTokens"],
            "elapsed_ms": request["ElapsedMS"], "output_cap": request["MaxOutputTokens"]}


def summarize(root):
    result = {}
    for route in ("DeepSeek", "magpie"):
        result[route] = {}
        configuration = None
        for build in ("baseline", "release"):
            samples = []
            for number in range(1, 4):
                case = f"manual_{number}"
                report = json.loads((root / build / route / case / "report.json").read_text())
                if not report["passed"] or report["scenario"] != case or not report["local_tools_only_fixture"]:
                    raise ValueError(f"Invalid paired sample: {build}/{route}/{case}")
                fingerprint = report["configuration_fingerprint"]
                if not fingerprint or (configuration is not None and fingerprint != configuration):
                    raise ValueError(f"Inconsistent paired configuration: {build}/{route}/{case}")
                configuration = fingerprint
                requests = [r for r in report["requests"] if not r.get("injected") and r["HTTPStatus"] == 200]
                first = next(idx for idx, req in enumerate(requests) if req["Kind"] == "summary")
                before = [r for r in requests[:first] if r["Kind"] == "main"]
                after = [r for r in requests[first + 1:] if r["Kind"] == "main"]
                evidence = prefix_samples(report)[0]
                if evidence["business"] != before[-1]["Index"] or evidence["summary"] != requests[first]["Index"]:
                    raise ValueError("Paired requests do not match wire evidence")
                samples.append({"sample": number, "shared": evidence["shared"],
                                "history_shared": evidence.get("history_shared"),
                                "business_reasoning": before[-1]["Reasoning"], "summary_reasoning": requests[first]["Reasoning"],
                                "cold": metrics(before[0]), "warm": metrics(before[-1]),
                                "summary": metrics(requests[first]), "next_1": metrics(after[0]),
                                "next_2": metrics(after[1])})
            medians = {}
            for step in ("cold", "warm", "summary", "next_1", "next_2"):
                medians[step] = {}
                for key in samples[0][step]:
                    values = [sample[step][key] for sample in samples]
                    medians[step][key] = None if None in values else statistics.median(values)
            result[route][build] = {"samples": samples, "medians": medians}
    return {"routes": result, "cache_write": None, "billed_cost": None,
            "scope": "Independent threads on historical and current host/module pairs with the same test driver. Cold/warm indicate request order, not a provider cache flush."}


def report_matrix(root, paired):
    lines = ["# Flower prefix compaction: live results", "", "[Build and module identity](build.txt) · [Exit status](result.txt) · [Resource release](cleanup.txt)", "",
             paired["scope"], "", "Injected requests are not upstream completions. Unknown billing and cache writes are not zero. Wire differences are observed, not inferred engine decisions. Host code and reasoning settings can differ; latency, output and cost differences cannot be attributed solely to caching."]
    lines.extend(["", "Protected matches compare the ordinary request with the summary head, including ordered tools, system instructions and native history. Full matches also include reasoning and tool choice. Later batches start with a checkpoint, so they can differ from the ordinary head."])
    for route, builds in paired["routes"].items():
        lines.extend(["", f"## {route} · release", "", "| Case | Result | Protected | Full | First wire difference | Protected difference | Peak summary input | Injected | Window | Minimum spare¹ |", "|---|---|---:|---:|---|---|---:|---:|---:|---:|"])
        for case in sorted((root / "release" / route).glob("*/report.json")):
            data = json.loads(case.read_text())
            requests = data["requests"]
            summaries = [r for r in requests if r["Kind"] == "summary" and r["HTTPStatus"] == 200 and not r.get("injected")]
            window = data["window"]
            spare = min((window - min(window // 100, 4096) - r["InputTokens"] - r["MaxOutputTokens"] for r in summaries), default=None)
            status = "PASS" if data["passed"] else "FAIL"
            evidence = prefix_samples(data)
            shared = sum(sample["shared"] for sample in evidence)
            history = [sample.get("history_shared") for sample in evidence]
            protected = "unknown" if None in history else f"{sum(history)}/{len(history)}"
            differences = ", ".join(sample.get("protected_difference", "—") for sample in evidence) or "—"
            wire = ", ".join(sample.get("first_wire_difference", "shared") for sample in evidence) or "—"
            peak = max((r["InputTokens"] for r in summaries), default="—")
            lines.append(f"| [{data['scenario']}]({case.relative_to(root)}) | {status} | {protected} | {shared}/{len(evidence)} | {wire} | {differences} | {peak} | {sum(bool(r.get('injected')) for r in requests)} | {window} | {spare if spare is not None else '—'} |")
        lines.extend(["", "| Construction | Sample | Protected | Full | Summary input | Cache read | Total output | Summary ms | Next 1 ms | Next 2 ms |", "|---|---|---|---|---:|---:|---:|---:|---:|---:|"])
        for build, result in builds.items():
            for sample in result["samples"] + [dict(result["medians"], sample="median", shared="—", history_shared="—")]:
                summary = sample["summary"]
                protected = sample["history_shared"] if sample["history_shared"] is not None else 'unknown'
                cached = summary["cache_read"] if summary["cache_read"] is not None else 'unknown'
                lines.append(f"| {build} | {sample['sample']} | {protected} | {sample['shared']} | {summary['input']} | {cached} | {summary['output']} | {summary['elapsed_ms']} | {sample['next_1']['elapsed_ms']} | {sample['next_2']['elapsed_ms']} |")
    lines.extend(["", "¹ Effective window − native input − wire output cap − safety margin. For the complete cold/warm request, summary and both post-install requests, see [paired native measurements](paired-samples.json). Three samples are not a reliable p95 or a monetary savings estimate."])
    (root / "matrix.md").write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    root = Path(sys.argv[1]); paired = summarize(root)
    report_matrix(root, paired)
    print(json.dumps(paired, indent=2))
