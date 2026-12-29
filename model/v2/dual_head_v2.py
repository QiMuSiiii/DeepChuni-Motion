"""V1-compatible transformer. Only the final block may spend future context."""
import copy
import io
import inspect
import math
import sys
from pathlib import Path

import torch
from torch import nn
import torch.nn.functional as F

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from dual_head_transformer import DualHeadTransformer, OUTPUTS as V1_OUTPUTS, FEATURES
if __package__:
    from .lookahead_mask import build_causal_lookahead_mask
else:
    from lookahead_mask import build_causal_lookahead_mask

OUTPUTS = V1_OUTPUTS + ["palm_z_cm", "beam_logits"]
OFFSETS = (-125, -80, -40, 0, 40, 80, 110, 130, 160, 200, 250)
NEW = ("condition.", "height.", "beam.")


def mode_probabilities(mode_logits):
    """Decode independent flags. The ONNX ABI continues to expose logits."""
    return mode_logits.float().sigmoid()


class _PortableNorm(nn.Module):
    """Keep statistics in double rather than LayerNormalization's FP32 stash."""
    def __init__(self, layer):
        super().__init__()
        self.weight, self.bias, self.eps = layer.weight, layer.bias, layer.eps

    def forward(self, x):
        y = x - x.mean(-1, keepdim=True)
        return y / (y.square().mean(-1, keepdim=True) + self.eps).sqrt() * self.weight + self.bias


class _PortableGELU(nn.Module):
    def forward(self, x):
        # ORT CPU lacks double Erf. Rational approximation to the normal tail.
        a = x.abs().clamp_max(12.)
        p = .03526249659989109
        for c in (.7003830644436881, 6.37396220353165, 33.912866078383,
                  112.0792914978709, 221.2135961699311, 220.2068679123761):
            p = p*a + c
        q = .08838834764831844
        for c in (1.755667163182642, 16.06417757920695, 86.78073220294608,
                  296.5642487796737, 637.3336333788311, 793.8265125199484, 440.4137358247522):
            q = q*a + c
        tail = (-.5*a.square()).exp() * p / q
        return x * torch.where(x < 0., tail, 1.-tail)


def precise_copy(model):
    """Optional CPU accuracy fallback, same weights and external FP32 ABI."""
    net = copy.deepcopy(model).cpu().double().eval()
    net.norm = _PortableNorm(net.norm)
    for layer in net.layers:
        layer.norm1 = _PortableNorm(layer.norm1)
        layer.norm2 = _PortableNorm(layer.norm2)
        layer.activation = _PortableGELU()
    net.decision[1] = _PortableGELU()
    net.residual[1] = _PortableGELU()
    return net


class DualHeadTransformerV2(DualHeadTransformer):
    def __init__(self, d_model=256, nhead=8, num_layers=6, dim_ff=1024,
                 max_len=256, dropout=.1, mode="full"):
        if mode not in ("full", "lookahead"):
            raise ValueError("one graph per mode")
        super().__init__(d_model, nhead, num_layers, dim_ff, max_len, dropout)
        self.mode = self.config["mode"] = mode
        self.condition = nn.Linear(1, d_model, bias=False)
        nn.init.normal_(self.condition.weight, std=.02)
        self.condition.requires_grad_(mode == "lookahead")
        self.height = nn.Linear(d_model, 22)
        self.beam = nn.Linear(d_model, 132)
        # Future neighbours, complete tails, ±2ms count and ±80ms mine flags are precomputed
        # across the chart. Even the last visible key must not carry them.
        safe = torch.ones(24, dtype=torch.bool)
        safe[[1, 2, 17, 18, 21, 22, 23]] = False
        self.register_buffer("local_columns", safe, persistent=False)

    def load_v1_backbone(self, state_dict):
        for key in ("model", "model_state_dict", "state_dict"):
            if key in state_dict:
                state_dict = state_dict[key]
                break
        if state_dict and all(k.startswith("module.") for k in state_dict):
            state_dict = {k[7:]: v for k, v in state_dict.items()}
        expected = {k: v for k, v in self.state_dict().items() if not k.startswith(NEW)}
        if expected.keys() != state_dict.keys():
            raise ValueError(f"V1 keys differ: {expected.keys() ^ state_dict.keys()}")
        for k, v in expected.items():
            w = state_dict[k]
            if not isinstance(w, torch.Tensor) or w.shape != v.shape or not w.is_floating_point():
                raise ValueError(f"invalid V1 tensor {k}")
            if not torch.isfinite(w).all():
                raise ValueError(f"nonfinite V1 tensor {k}")
        # The validated V1 key set is exact. Expose the new layers to callers.
        return self.load_state_dict(state_dict, strict=False)

    def _block(self, layer, z, allow):
        b, t = z.shape[:2]
        h, d = self.config["nhead"], self.config["d_model"]
        a = layer.self_attn
        qkv = F.linear(layer.norm1(z), a.in_proj_weight, a.in_proj_bias)
        q, k, v = qkv.reshape(b, t, 3, h, d // h).permute(2, 0, 3, 1, 4).unbind(0)
        logits = (q @ k.transpose(-2, -1)) / math.sqrt(d // h)
        # Finite sentinel also handles queries in an entirely padded sequence.
        scores = logits if logits.dtype == torch.float64 else logits.float()
        w = scores.masked_fill(~allow[:, None], -1e30).softmax(-1)
        w = F.dropout(w, a.dropout, self.training)
        attended = (w.to(v.dtype) @ v).transpose(1, 2).reshape(b, t, d)
        z = z + layer.dropout1(a.out_proj(attended))
        u = layer.dropout(layer.activation(layer.linear1(layer.norm2(z))))
        return z + layer.dropout2(layer.linear2(u))

    def forward(self, input_feats, attn_mask, event_ms=None, lookahead_ms=None):
        m = attn_mask[..., None]
        x = input_feats.masked_fill(~m, 0.)
        pos = torch.arange(x.shape[1], device=x.device)
        phase = pos.float()[:, None] * self.freq
        past = allowed = attn_mask[:, None, :]
        if self.mode == "lookahead":
            if event_ms is None or lookahead_ms is None:
                raise ValueError("lookahead requires event_ms and lookahead_ms")
            x = x.masked_fill(~self.local_columns, 0.)
            allowed = build_causal_lookahead_mask(attn_mask, event_ms, lookahead_ms)
            # The shared helper tolerates 1 us. V2 must exclude even the next
            # representable time after the exact boundary.
            limit = event_ms.double()[:, :, None] + lookahead_ms.double()[:, None, None].clamp_min(0.)
            allowed = allowed & (event_ms.double()[:, None, :] <= limit)
            # Exact <=, without 1e-3 accumulation through intermediate keys.
            past = past & (event_ms[:, None, :] <= event_ms[:, :, None])
        precise = self.freq.dtype == torch.float64
        x = x.to(self.freq.dtype)
        cosine = (phase + math.pi/2).sin() if precise else phase.cos()
        z = self.embed(x) + self.time(x[..., :3]) + torch.cat((phase.sin(), cosine), -1)
        if self.mode == "lookahead":
            log_h = (lookahead_ms.to(x.dtype).clamp_min(1.) / 1000.).log() / math.log(10.)
            z = z + self.condition(log_h[:, None, None])
        for i, layer in enumerate(self.layers):
            z = self._block(layer, z, allowed if i == len(self.layers) - 1 else past)
        z = self.norm(z).masked_fill(~m, 0.)
        decisions = self.decision(z).masked_fill(~m, 0.).split((2, 6, 8, 2), -1)
        anchor = torch.cat((x[..., 5:6], x[..., 5:6], .05 * x[..., 20:21]), -1)
        traj = (anchor + self.residual(z)).masked_fill(~m, 0.)
        pool_mask = attn_mask
        if self.mode == "lookahead":
            # A single [B] score must be safe for *every* query, even after DPO.
            first = event_ms.masked_fill(~attn_mask, 1e30).amin(1, keepdim=True)
            pool_mask = attn_mask & (event_ms == first)
        w = self.pool(z).squeeze(-1).to(x.dtype).masked_fill(~pool_mask, -1e30).softmax(1)
        pref = self.preference((z * w[..., None]).sum(1)).squeeze(-1)
        pref = pref.masked_fill(~attn_mask.any(1), 0.)
        raw = self.height(z).to(x.dtype)
        raised = F.relu(raw) + (1. + (-raw.abs()).exp()).log() if precise else F.softplus(raw)
        height = (raised * 5.).masked_fill(~m, 0.)
        beams = self.beam(z).masked_fill(~m, 0.)
        b, t = x.shape[:2]
        result = (*decisions, traj, pref, height.reshape(b, t, 11, 2), beams.reshape(b, t, 11, 12))
        return tuple(a.float() for a in result) if precise else result


def v1_onnx_state(path):
    """Recover V1 trainable tensors from the archived PyTorch legacy export.
    Linear MatMul constants are transposed and anonymous. Map by graph operation,
    never by sorting numeric initializer suffixes.
    """
    import onnx
    from onnx import numpy_helper
    graph = onnx.load(str(path)).graph
    values = {v.name: torch.from_numpy(numpy_helper.to_array(v).copy()) for v in graph.initializer}
    for n in graph.node:
        if n.op_type == "Identity" and n.input[0] in values:
            values[n.output[0]] = values[n.input[0]]
    state = {k: v for k, v in values.items() if not k.startswith("onnx::")}
    linear = ["embed", "time"]
    for i in range(6):
        linear.extend(f"layers.{i}.{k}" for k in ("self_attn.in_proj", "self_attn.out_proj", "linear1", "linear2"))
    linear.extend(["decision.0", "decision.2", "residual.0", "residual.2", "pool"])
    matrices = [values[n.input[1]] for n in graph.node if n.op_type == "MatMul" and n.input[1] in values]
    if len(matrices) != len(linear):
        raise ValueError("not the archived F44 V1 graph")
    for key, mat in zip(linear, matrices):
        state[key + ("_weight" if key.endswith("in_proj") else ".weight")] = mat.t().contiguous()
    return state


def warm_start(model, path):
    if path.suffix == ".onnx":
        state = v1_onnx_state(path)
    else:
        state = torch.load(path, map_location="cpu", weights_only=True)
        if "config" in state:
            for key in ("nhead", "d_model", "num_layers", "dim_ff"):
                if key in state["config"] and state["config"][key] != model.config[key]:
                    raise ValueError("V1 config mismatch: " + key)
    model.load_v1_backbone(state)


def find_v1(root):
    for name in ("best_rl.pt", "best_sft.pt", "train.pt", "f44_dualhead.onnx"):
        for folder in ("checkpoints/latest", "checkpoints", "models", "model", ""):
            p = root / folder / name
            if p.is_file():
                return p
    raise FileNotFoundError("supply --v1 with V1 checkpoint or archived f44_dualhead.onnx")


def input_names(mode):
    return ["input_feats", "attn_mask"] + (["event_ms", "lookahead_ms"] if mode == "lookahead" else [])


def export_to_onnx(model, path, precise=False):
    import onnx
    net = precise_copy(model) if precise else copy.deepcopy(model).float().cpu().eval()
    names = input_names(net.mode)
    sample = (torch.zeros(2, 11, 24), torch.ones(2, 11, dtype=torch.bool),
              torch.arange(11).float().repeat(2, 1) * 90, torch.tensor([350., 650.]))
    axes = {n: ({0: "batch"} if n in ("lookahead_ms", "pref_score") else {0: "batch", 1: "seq"})
            for n in names + OUTPUTS}
    opts = {"dynamo": False} if "dynamo" in inspect.signature(torch.onnx.export).parameters else {}
    buffer = io.BytesIO()
    torch.onnx.export(net, sample[:len(names)], buffer, input_names=names, output_names=OUTPUTS,
                      dynamic_axes=axes, opset_version=17, **opts)
    proto = onnx.load_model_from_string(buffer.getvalue())
    if not any(v.domain == "" and v.version == 17 for v in proto.opset_import):
        raise ValueError("expected ONNX opset 17")
    if [v.name for v in proto.graph.input] != names or [v.name for v in proto.graph.output] != OUTPUTS:
        raise ValueError("ONNX signature changed")
    for out, tail in zip(proto.graph.output, [(2,), (6,), (8,), (2,), (3,), (), (11, 2), (11, 12)]):
        for i, width in enumerate(tail, 2):
            out.type.tensor_type.shape.dim[i].dim_value = width
    onnx.checker.check_model(proto)
    if isinstance(path, io.BytesIO):
        path.seek(0)
        path.truncate()
        path.write(proto.SerializeToString())
    else:
        onnx.save(proto, str(path))
    return net
