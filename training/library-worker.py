"""Long-lived CPU-only inference process. Input is chart geometry, never annotations."""
import json
import sys
from pathlib import Path

import torch
from hybrid import infer, inputs, load_model

torch.set_num_threads(1)
torch.set_num_interop_threads(1)
root = Path('output/v4_r1_hybrid')
model = load_model(root)
print(json.dumps({'ready': json.loads((root/'metrics.json').read_text())['weights']}), flush=True)
with torch.inference_mode():
    for line in sys.stdin:
        try:
            rows = infer(model, inputs(json.loads(line)))
            result = json.dumps({'rows': rows}, allow_nan=False, separators=(',', ':'))
        except Exception as exc:
            result = json.dumps({'error': str(exc)})
        print(result, flush=True)
