"""Reproduce the final model's discrete L4 output on CPU without fitting.
The optional stdin interface receives geometry only, never label documents.
"""
import json
import sys
from pathlib import Path

import torch

from hybrid import infer, inputs, load_model, sha

root = Path('output/v4_r1_hybrid')


def audit(net):
    raw = (root / 'hybrid.json').read_bytes()
    ds = json.loads(raw)
    pred = json.loads((root / 'predictions.json').read_bytes())
    meta = json.loads((root / 'metrics.json').read_bytes())
    assert sha(raw) == meta['data']
    assert len(meta['folds']) == 5 and meta['epochs'] == 78
    assert set(ds['train']) == {'3-2', '710-3', '317-3'}
    assert not set(ds['stress']).intersection(ds['train'])
    assert set(ds['stress']) == set(pred['stress']) and len(ds['stress']) == 10
    assert '1014-3' not in ds['stress']
    count = keep = checks = changed = gates = 0
    mismatches = []
    for key, part in ds['train'].items():
        n = len(part['y'])
        assert n == len(part['x']) == len(pred['oof'][key]) == len(pred['transfer'][key])
        index = [-1] * n
        for chart, l, r, f in ds['plan']:
            if chart != key:
                continue
            assert 0 <= l < r <= n and all(q == -1 for q in index[l:r])
            index[l:r] = [f] * (r - l)
        assert set(index) == set(range(5))
        count += sum(y is not None for y in part['y'])
        keep += sum(y[-1] for y in part['y'] if y)
    assert (count, keep) == (3370, 1541)
    for key, chart in ds['stress'].items():
        actual = infer(net, inputs(chart['x']))
        for i, (a, b) in enumerate(zip(actual, pred['stress'][key], strict=True)):
            checks += 1
            gates += int((a[3] >= .5) != (b[3] >= .5))
            changed += int(a[:3] != b[:3])
            if a[:3] != b[:3]:
                mismatches.append(dict(chart=key, noteId=chart['x'][i][0], cpu=a, gpu=b))
    result = dict(eligible=count, keep=keep, blocks=len(ds['plan']),
                  stressEvents=checks, discreteDifferences=changed, keepDifferences=gates,
                  details=mismatches)
    (root / 'cpu-check.json').write_text(json.dumps(result, indent=2))
    print(result)


if __name__ == '__main__':
    torch.set_num_threads(2)
    model = load_model(root)
    if sys.argv[1:] == ['--geometry-stdin']:
        print(json.dumps(infer(model, inputs(json.load(sys.stdin)))))
    else:
        audit(model)
