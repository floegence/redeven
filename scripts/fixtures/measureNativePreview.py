"""Measure the signed capture helper and its relay, using only the isolated pad."""
import base64
import json
import os
import re
import statistics
import subprocess
import sys
import time
from pathlib import Path

root = Path(os.environ['FLOEGENCE_TEST_ARTIFACTS']).resolve()
reports = Path(os.environ['FLOEGENCE_TEST_REPORTS'])
helper = root / 'redeven-computer-host'
bundle = os.environ['REDEVEN_PREVIEW_FIXTURE_ID']
assert sys.platform == 'darwin' and bundle.startswith('dev.floegence.preview.p')
process = subprocess.Popen([helper, '--protocol-version', '4'], stdin=subprocess.PIPE, stdout=subprocess.PIPE)


def invoke(tool, target='desktop-main', **options):
    rid = os.urandom(8).hex()
    request = dict(protocol_version=4, request_id=rid, target_id=target, tool_name=tool,
                   args=options.pop('args', {}), full_access=True, **options)
    process.stdin.write(json.dumps(request).encode() + b'\n')
    process.stdin.flush()
    header = process.stdout.readline()
    message = json.loads(header)
    while message['type'] in ('started', 'pointer'):
        assert message['request_id'] == rid and message['target_id'] == target
        header = process.stdout.readline()
        message = json.loads(header)
    assert message['request_id'] == rid and message['target_id'] == target
    assert message['type'] == 'result', message.get('error_code')
    data = message['payload']
    size = message.get('media_bytes', 0)
    assert 0 <= size <= 10 << 20
    body = process.stdout.read(size) if size else base64.b64decode(data.pop('screenshot_base64', ''))
    return data, body, len(header) + size


def device_utilization():
    # Device-wide sampled context, not process-attributed GPU utilization.
    raw = subprocess.run(['ioreg', '-r', '-l', '-w', '0', '-c', 'AGXAccelerator'],
                         capture_output=True, timeout=2).stdout
    matches = re.findall(rb'"Device Utilization %"=([0-9]+)', raw)
    return int(matches[0]) if len(matches) == 1 else None


def stats(pids):
    rows = subprocess.check_output(['ps', '-p', ','.join(map(str, pids)), '-o', 'time=,rss='], text=True).splitlines()
    assert len(rows) == len(pids)
    cpu = memory = 0
    for row in rows:
        elapsed, rss = row.split()
        cpu += sum(float(value) * 60 ** i for i, value in enumerate(reversed(elapsed.split(':'))))
        memory += int(rss)
    return cpu, memory / 1024


def benchmark(target, pids, gpu, fps=10, seconds=8):
    path = 'metal' if gpu else 'png'
    options = dict(preview_width=640, preview_height=392) if gpu else {}
    def capture():
        frame, image, size = invoke('computer_capture_screenshot', target, live_frame=True, **options)
        assert (frame['width'], frame['height']) == (640, 392)
        assert frame['screenshot_mime'] == ('image/jpeg' if gpu else 'image/png')
        return frame.get('metal_ms'), image, size
    for _ in range(3):
        capture()
    cpu, rss = stats(pids)
    started = time.monotonic()
    latency, metal, sizes, memory = [], [], [], [rss]
    device = []
    for i in range(fps * seconds):
        due = started + i / fps
        if time.monotonic() > due + 1 / fps:
            continue
        time.sleep(max(0, due - time.monotonic()))
        before = time.monotonic()
        cost, image, size = capture()
        latency.append(1000 * (time.monotonic() - before))
        if cost is not None:
            metal.append(cost)
        sizes.append(size)
        if i % fps == 0:
            memory.append(stats(pids)[1])
            value = device_utilization()
            if value is not None:
                device.append(value)
    time.sleep(max(0, started + seconds - time.monotonic()))
    active = time.monotonic() - started
    end, rss = stats(pids)
    time.sleep(3)
    idle, rest = stats(pids)
    (reports / (path + ('.jpg' if gpu else '.png'))).write_bytes(image)
    return dict(path=path, frames=len(sizes), seconds=active, fps=len(sizes)/active, missed=fps*seconds-len(sizes),
                cpu_pct=100*(end-cpu)/active, peak_sampled_rss_mib=max(memory+[rss]), idle_cpu_pct=(idle-end)*100/3,
                idle_rss_mib=rest, device_utilization_pct=device, idle_device_pct=device_utilization(),
                mean_bytes=statistics.mean(sizes), median_ms=statistics.median(latency),
                p95_ms=statistics.quantiles(latency,n=20)[18], gpu_command_ms=statistics.mean(metal) if metal else None)


try:
    for _ in range(6):
        time.sleep(.4)
        inventory = invoke('computer_list_targets')[0]['targets']
        windows = [w for w in inventory if w['app_bundle_id'] == bundle and 'Preview Lab' in w['display_name']]
        if windows:
            break
    assert len(windows) == 1
    target = windows[0]['id']
    rows = subprocess.check_output(['ps', '-axo', 'pid=,command='], text=True).splitlines()
    pids = [int(line.split()[0]) for line in rows if line.strip().split(maxsplit=1)[-1].startswith(str(root / 'Redeven Desktop Access Dev.app')+'/')]
    assert len(pids) == 1, len(pids)
    pids.append(process.pid)
    result = [benchmark(target, pids, mode) for mode in (False, True)]
    control = Path(os.environ['REDEVEN_PREVIEW_FIXTURE_CONTROL'])
    assert control == Path(os.environ['FLOEGENCE_TEST_RUN_DIR']) / 't/lab-command'
    control.write_text('freeze')
    time.sleep(.5)
    baseline = invoke('computer_capture_screenshot', target)[1]
    ack = invoke('computer.action', target, args=dict(action='hover', x=160, y=100),
                 script_operation=True, feedback_scope='fixture')[0]
    assert ack['action_executed'] and not ack['background_interference']
    time.sleep(.4)
    observed = invoke('computer_capture_screenshot', target)[1]
    assert baseline and baseline == observed, 'native overlay changed the model screenshot'
    (reports / 'model.png').write_bytes(observed)
    print('Identical model PNG during native feedback', len(observed), flush=True)
    print(result, flush=True)
    (reports / 'capture.json').write_text(json.dumps(result, indent=2))
finally:
    process.stdin.close()
    process.wait(timeout=10)
