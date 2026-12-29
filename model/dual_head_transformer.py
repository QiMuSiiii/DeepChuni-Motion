"""F44 geometry-only planner. No chart metadata or targets enter forward()."""
import copy
import inspect
import math
from pathlib import Path

import torch
from torch import nn
import torch.nn.functional as F

FEATURES = ("dt_prev dt_next dur l_norm r_norm mid_norm width_norm is_tap is_ex "
            "is_hold is_slide is_flick is_air is_airhold_slide is_mine air_dx air_dz "
            "slide_end_mid slide_curv conc_sust prev_dx next_dx sim_count has_near_mine").split()
OUTPUTS = "hand_logits finger_logits mode_logits row_logits traj_pred pref_score".split()


class DualHeadTransformer(nn.Module):
    def __init__(self, d_model=256, nhead=8, num_layers=6, dim_ff=1024,
                 max_len=256, dropout=0.1):
        super().__init__()
        if d_model % nhead or d_model % 2 or max_len < 1 or num_layers < 1:
            raise ValueError("Invalid transformer dimensions")
        self.config = dict(d_model=d_model, nhead=nhead, num_layers=num_layers,
                           dim_ff=dim_ff, max_len=max_len, dropout=dropout)
        self.embed = nn.Linear(24, d_model)
        self.time = nn.Linear(3, d_model, bias=False)
        # Dynamic sinusoid also permits inference beyond the training window.
        self.register_buffer("freq", torch.exp(torch.arange(0, d_model, 2).float()
                                              * (-math.log(10000.) / d_model)))
        self.layers = nn.ModuleList(nn.TransformerEncoderLayer(
            d_model, nhead, dim_ff, dropout, activation="gelu",
            batch_first=True, norm_first=True) for _ in range(num_layers))
        self.norm = nn.LayerNorm(d_model)
        self.decision = nn.Sequential(nn.Linear(d_model, 2*d_model), nn.GELU(),
                                      nn.Linear(2*d_model, 18))
        self.residual = nn.Sequential(nn.Linear(d_model, 2*d_model), nn.GELU(),
                                      nn.Linear(2*d_model, 3))
        self.pool = nn.Linear(d_model, 1)
        self.preference = nn.Sequential(nn.Linear(d_model, 128), nn.Tanh(), nn.Linear(128, 1))
        # No votes means an exactly neutral preference, including during RL.
        nn.init.zeros_(self.preference[-1].weight)
        nn.init.zeros_(self.preference[-1].bias)

    def _export_layer(self, layer, x, mask):
        # Same pre-norm MHA weights as training. Avoid legacy MHA's static
        # seq-length reshapes and fused aten::_transformer_encoder_layer_fwd.
        b, t = x.shape[:2]
        h, d = self.config["nhead"], self.config["d_model"]
        a = layer.self_attn
        qkv = F.linear(layer.norm1(x), a.in_proj_weight, a.in_proj_bias)
        q, k, v = qkv.reshape(b, t, 3, h, d // h).permute(2, 0, 3, 1, 4).unbind(0)
        logits = (q @ k.transpose(-1, -2)) / math.sqrt(d // h)
        w = logits.masked_fill(~mask[:, None, None, :], -1e9).softmax(-1)
        x = x + a.out_proj((w @ v).transpose(1, 2).reshape(b, t, d))
        return x + layer.linear2(F.gelu(layer.linear1(layer.norm2(x))))

    def forward(self, input_feats, attn_mask):
        m = attn_mask.unsqueeze(-1)
        x = input_feats.masked_fill(~m, 0.)
        pos = torch.arange(x.shape[1], device=x.device)
        phase = pos.float()[:, None] * self.freq
        pe = torch.cat((phase.sin(), phase.cos()), -1)
        # A dummy key for entirely padded rows avoids softmax(-inf,...,-inf).
        safe = attn_mask | ((pos == 0)[None] & ~attn_mask.any(1, keepdim=True))
        z = self.embed(x) + self.time(x[..., :3]) + pe
        for layer in self.layers:
            if torch.onnx.is_in_onnx_export():
                z = self._export_layer(layer, z, safe)
            else:
                z = layer(z, src_key_padding_mask=~safe)
        z = self.norm(z).masked_fill(~m, 0.)
        decisions = self.decision(z).masked_fill(~m, 0.).split((2, 6, 8, 2), -1)
        anchor = torch.cat((x[..., 5:6], x[..., 5:6], .05 * x[..., 20:21]), -1)
        traj = (anchor + self.residual(z)).masked_fill(~m, 0.)
        w = self.pool(z).squeeze(-1).masked_fill(~safe, -1e4).softmax(1)
        score = self.preference((z * w.unsqueeze(-1)).sum(1)).squeeze(-1)
        return (*decisions, traj, score.masked_fill(~attn_mask.any(1), 0.))


def mean_valid(x, valid):
    return (x * valid).sum(-1) / valid.float().sum(-1).clamp_min(1.)


def predecessor(mask):
    """Previous true index, -1 if absent. Linear memory even for B*K rollouts."""
    idx = torch.arange(mask.shape[1], device=mask.device)
    return F.pad(torch.where(mask, idx, -1).cummax(1).values[:, :-1], (1, 0), value=-1)


def take(x, idx):
    return x.gather(1, idx.clamp_min(0))


class ErgonomicPhysicsSurrogateLoss(nn.Module):
    """Soft costs in [B,5]. Geometry infers rail links, never a hidden note ID.
    16 lanes = 32 half-lane cells. This is not the frozen LXNS judge.
    """
    names = ("continuity", "rapidRev", "rows", "brick", "reach")

    def __init__(self, weights=(1., .5, .7, .6, 1.)):
        super().__init__()
        self.register_buffer("weights", torch.tensor(weights, dtype=torch.float32))

    def components(self, outputs, feats, event_ms, attn_mask, actions=None):
        hand, _, mode, row, traj, _ = outputs
        if actions is None:
            right = hand.float().softmax(-1)[..., 1]
            bot = row.float().softmax(-1)[..., 1]
            brick, swipe = mode.float().sigmoid()[..., 1:3].unbind(-1)
        else:
            right, bot, brick, swipe = actions
        t, x = event_ms.float(), feats.float()
        palm, tip, dx = (traj.float() * 32.).unbind(-1)
        valid = attn_mask & (x[..., 14] < .5)
        sustain = ((x[..., 9] + x[..., 10]) > .5) & valid
        ground = valid & (sustain | ((x[..., 7] + x[..., 8] + x[..., 11]) > .5))
        mid, width = x[..., 5] * 32., x[..., 6] * 32.
        # Skip intervening taps. Connect plausible end-to-start rail continuations.
        p = predecessor(sustain)
        dt = t - take(t, p)
        end = torch.where(x[..., 10] > .5, x[..., 17] * 32., mid)
        linked = (sustain & (p >= 0) & (dt > .1)
                  & ((dt <= 220) | (x[..., 19] > 0))
                  & ((mid - take(end, p)).abs() <= 2 + .5 * width))
        prev_r = take(right, p)
        continuity = mean_valid(right + prev_r - 2 * right * prev_r, linked)

        # Discrete predecessor selection, differentiable confidence and velocities.
        # Use distinct timestamps so simultaneous fingers cannot create infinite speed.
        motion = torch.zeros_like(t)
        count = torch.zeros_like(t)
        for prob, hard in ((right, right >= .5), (1 - right, right < .5)):
            active = valid & hard
            j = predecessor(active)
            unique = active & ((j < 0) | (t - take(t, j) > .1))
            j = predecessor(unique)
            i = take(j, j)
            d1, d0 = t - take(t, j), take(t, j) - take(t, i)
            v1 = (palm - take(palm, j)) * 16.67 / d1.clamp_min(8.33)
            v0 = (take(palm, j) - take(palm, i)) * 16.67 / d0.clamp_min(8.33)
            mask = unique & (j >= 0) & (i >= 0) & (d1 <= 180) & (d0 <= 180)
            confidence = (prob + take(prob, j) + take(prob, i)) / 3
            reverse = F.relu(-v0 * v1) * (d1 <= 90)
            accel = (v1 - v0).abs() * 33.34 / (d0 + d1).clamp_min(16.67)
            stop = F.relu(v0.abs() - v1.abs() - .7) * (d1 <= 90)
            motion += mask * confidence * (reverse + .2 * accel + .3 * stop).log1p()
            count += mask.float()
        rapid = motion.sum(1) / count.sum(1).clamp_min(1)
        rows = mean_valid(torch.where(sustain, 1 - bot, bot), ground & (x[..., 19] > 0))

        # Pair each chord member with up to four neighbours, including interleaved AIR.
        cluster = clash = torch.zeros_like(rapid)
        for shift in range(1, 5):
            idx = torch.arange(t.size(1), device=t.device)[None].expand_as(t) - shift
            pair = ground & (idx >= 0) & take(ground, idx) & ((t - take(t, idx)).abs() < 1.)
            r, a = take(right, idx), take(palm, idx)
            gap = (mid - take(mid, idx)).abs()
            near = pair & (gap <= 8) & (width + take(width, idx) >= 6) & ~sustain & ~take(sustain, idx)
            cluster = cluster + mean_valid(right + r - 2 * right * r
                                            + (2 - brick - take(brick, idx)) * .5
                                            + (palm - a).abs() / 8., near)
            # Positive row separation or crossing guidance relaxes the safety margin.
            guide = (bot - take(bot, idx)).abs() + (x[..., 19] > 0).float()
            margin = 2. - guide.clamp_max(1.) * 1.75
            collision = ((1 - right) * r * F.relu(palm - a + margin)
                         + right * (1 - r) * F.relu(a - palm + margin))
            clash = clash + mean_valid(collision / (4 + 4 * guide), pair)
        # Constrain contact to the actual half-lane sensor interval and hand span.
        lo, hi = (x[..., 3] * 32).round(), (x[..., 4] * 32).round()
        outside = F.relu(lo + .25 - tip) + F.relu(tip - hi + .25)
        overreach = F.relu((palm - tip).abs() - 7.) + F.relu(-palm) + F.relu(palm - 32)
        flick = x[..., 11] > .5
        cuts = torch.where(flick, 1 - swipe + F.relu(.5 - dx.abs()),
                           swipe * (width <= 4) * (~sustain) * (x[..., 19] <= 0))
        reach = mean_valid((outside + overreach) / 4 + cuts, ground) + clash
        return torch.stack((continuity, rapid, rows, cluster, reach), dim=1)

    def forward(self, outputs, feats, event_ms, attn_mask, reduction="mean", actions=None):
        cost = self.components(outputs, feats, event_ms, attn_mask, actions) @ self.weights
        return cost if reduction == "none" else cost.mean()


def verify_onnx(model, path, atol=1e-3):
    import numpy as np
    import onnxruntime as ort
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    assert [i.name for i in session.get_inputs()] == ["input_feats", "attn_mask"]
    assert [o.name for o in session.get_outputs()] == OUTPUTS
    model = copy.deepcopy(model).float().cpu().eval()
    rng = torch.Generator().manual_seed(44)
    errors = dict.fromkeys(OUTPUTS, 0.)
    with torch.no_grad():
        for b, t in ((1, 1), (3, 37), (2, model.config["max_len"])):
            x = torch.randn(b, t, 24, generator=rng)
            mask = torch.ones(b, t, dtype=torch.bool)
            if b > 1:
                mask[0, t // 2:] = False
            if b > 2:
                mask[-1] = False
            expected = model(x, mask)
            actual = session.run(None, {"input_feats": x.numpy(), "attn_mask": mask.numpy()})
            for name, u, v in zip(OUTPUTS, expected, actual):
                assert v.shape == tuple(u.shape) and v.dtype == np.float32, name
                delta = float(np.abs(v - u.numpy()).max())
                if not delta < atol:
                    raise ValueError(f"{name}: max abs error {delta} at {b}x{t}")
                errors[name] = max(delta, errors[name])
    return errors


def export_to_onnx(model, out_path, opset=17):
    import onnx
    path = Path(out_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    net = copy.deepcopy(model).cpu().float().eval()
    names = ["input_feats", "attn_mask"]
    axes = {k: {0: "batch", 1: "seq"} for k in names + OUTPUTS[:-1]}
    axes["pref_score"] = {0: "batch"}
    opts = {"dynamo": False} if "dynamo" in inspect.signature(torch.onnx.export).parameters else {}
    sample = (torch.randn(2, 11, 24), torch.ones(2, 11, dtype=torch.bool))
    with torch.no_grad():
        for y, width in zip(net(*sample), (2, 6, 8, 2, 3, None)):
            if tuple(y.shape) != ((2, 11, width) if width else (2,)):
                raise ValueError("PyTorch output shape mismatch")
    torch.onnx.export(net, sample,
                      str(path), input_names=names, output_names=OUTPUTS, dynamic_axes=axes,
                      opset_version=opset, **opts)
    onnx.checker.check_model(str(path))
    proto = onnx.load(str(path))
    if not any(o.domain == "" and o.version == opset for o in proto.opset_import):
        raise ValueError("unexpected default opset")
    tensors = [*proto.graph.input, *proto.graph.output]
    if [v.name for v in tensors] != names + OUTPUTS:
        raise ValueError("ONNX I/O names changed")
    for v, width in zip(tensors, (24, None, 2, 6, 8, 2, 3, None)):
        spec = v.type.tensor_type
        expected = ["batch"] if v.name == "pref_score" else ["batch", "seq"]
        if width is not None:
            expected.append(width)
            # Some legacy exporters leave Split's known last dimension symbolic.
            if v.name in OUTPUTS and spec.shape.dim[-1].dim_param:
                spec.shape.dim[-1].dim_value = width
        actual = [d.dim_param or d.dim_value for d in spec.shape.dim]
        kind = onnx.TensorProto.BOOL if v.name == "attn_mask" else onnx.TensorProto.FLOAT
        if actual != expected or spec.elem_type != kind:
            raise ValueError(f"ONNX signature {v.name}: {actual} vs {expected}")
    onnx.checker.check_model(proto)
    onnx.save(proto, str(path))
    try:
        import onnxruntime  # noqa: F401
    except ModuleNotFoundError as exc:
        if exc.name != "onnxruntime":
            raise
        return None
    return verify_onnx(net, path)
