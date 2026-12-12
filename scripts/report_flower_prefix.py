import json
import statistics
import sys
from pathlib import Path


def shared(previous, summary):
    head = summary["MessageHashes"][:-1]
    return bool(head and summary["ToolsHash"] == previous["ToolsHash"]
                and summary["SystemHash"] == previous["SystemHash"]
                and head == previous["MessageHashes"][:len(head)])


def metrics(request):
    return {"input": request["InputTokens"], "output": request["OutputTokens"],
            "cache_read": request["native_cache_read"], "reasoning": request["ReasoningTokens"],
            "elapsed_ms": request["ElapsedMS"], "output_cap": request["MaxOutputTokens"]}


def summarize(root):
    result = {}
    for route in ("DeepSeek", "magpie"):
        result[route] = {}
        for build in ("baseline", "candidate"):
            samples = []
            for number in range(1, 4):
                report = json.loads((root / build / route / f"manual_{number}" / "report.json").read_text())
                if not report["passed"]:
                    raise ValueError(f"{build}/{route}/manual_{number} failed")
                requests = [r for r in report["requests"] if not r.get("injected") and r["HTTPStatus"] == 200]
                first = next(idx for idx, req in enumerate(requests) if req["Kind"] == "summary")
                before = [r for r in requests[:first] if r["Kind"] == "main"]
                after = [r for r in requests[first + 1:] if r["Kind"] == "main"]
                samples.append({"sample": number, "shared": shared(before[-1], requests[first]),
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
            "scope": "Independent threads; cold/warm indicate request order, not a provider cache flush."}


def report_matrix(root, paired):
    lines = ["# Flower prefix compaction: live results", "", "[Build and module identity](build.txt) · [Exit status](result.txt) · [Resource release](cleanup.txt)", "",
             "Requests marked injected are not upstream completions. Unknown billing and cache-write data are not zero. Cold/warm describe thread order, not a remote cache reset."]
    for route, builds in paired["routes"].items():
        lines.extend(["", f"## {route}", "", "| Candidate case | Result | Upstream summaries | Injected requests | Window | Minimum spare tokens¹ |", "|---|---|---:|---:|---:|---:|"])
        for case in sorted((root / "candidate" / route).glob("*/report.json")):
            data = json.loads(case.read_text())
            requests = data["requests"]
            summaries = [r for r in requests if r["Kind"] == "summary" and r["HTTPStatus"] == 200 and not r.get("injected")]
            window = data["window"]
            spare = min((window - min(window // 100, 4096) - r["InputTokens"] - r["MaxOutputTokens"] for r in summaries), default=None)
            status = "PASS" if data["passed"] else "FAIL"
            lines.append(f"| [{data['scenario']}]({case.relative_to(root)}) | {status} | {len(summaries)} | {sum(bool(r.get('injected')) for r in requests)} | {window} | {spare if spare is not None else '—'} |")
        lines.extend(["", "| Construction | Sample | Shared prefix | Summary input | Cache read | Total output | Summary ms | Next 1 ms | Next 2 ms |", "|---|---|---|---:|---:|---:|---:|---:|---:|"])
        for build, result in builds.items():
            for sample in result["samples"] + [dict(result["medians"], sample="median", shared="—")]:
                summary = sample["summary"]
                cached = summary["cache_read"] if summary["cache_read"] is not None else 'unknown'
                lines.append(f"| {build} | {sample['sample']} | {sample['shared']} | {summary['input']} | {cached} | {summary['output']} | {summary['elapsed_ms']} | {sample['next_1']['elapsed_ms']} | {sample['next_2']['elapsed_ms']} |")
    lines.extend(["", "¹ Effective window − native input − wire output cap − safety margin. For the complete cold/warm request, summary and both post-install requests, see [paired native measurements](paired-samples.json). Three samples are not a reliable p95 or a monetary savings estimate."])
    (root / "matrix.md").write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    root = Path(sys.argv[1]); paired = summarize(root)
    report_matrix(root, paired)
    print(json.dumps(paired, indent=2))
