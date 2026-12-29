"""Float32, sequence-wise physical costs. No chart attributes are read here."""
import json
import math
from pathlib import Path
import numpy as np
try:
    import torch
except ModuleNotFoundError as exc:
    if exc.name != "torch":
        raise
    torch = None  # Allow the same four formulas to run in the NumPy audit.
if torch is not None:
    from torch import nn
    import torch.nn.functional as F
    if __package__:
        from .dual_head_v2 import OFFSETS
    else:
        from dual_head_v2 import OFFSETS


PREF_NAMES = ("Lbrick", "Lrole_lock", "Lfork", "Lzigzag")
PREF_FAMILIES = ("TAP", "AIR", "MULTI", "REV")
PREF_DEFAULTS = (1., 1., 1., 1.)


def family_weights(path):
    out = dict.fromkeys(("TAP", "CUT", "START", "SINGLE", "MULTI", "TAIL", "REV", "AIR"), 1.)
    if not path:
        return out
    spec = json.loads(Path(path).read_text(encoding="utf-8-sig"))
    # Never interpret case evidence, estimated impact or score shares as weights.
    values = dict(spec.get("family_weights", {}))
    families = spec.get("families", [])
    if isinstance(families, dict):
        families = [dict(v, family_id=k) if isinstance(v, dict) else dict(family_id=k, weight=v)
                    for k, v in families.items()]
    for row in families:
        for key in ("weight", "loss_weight", "training_weight"):
            if key in row:
                values[row["family_id"]] = row[key]
                break
    for key, value in values.items():
        if key in out:
            v = float(value)
            if not math.isfinite(v) or v < 0:
                raise ValueError("invalid family weight " + key)
            out[key] = v
    return out


def avg(x, w):
    w = torch.broadcast_to(w.float(), x.shape)
    return (x * w).flatten(1).sum(1) / w.flatten(1).sum(1).clamp_min(1.)


def at(x, index):
    return x.gather(1, index.long()[..., None].expand(-1, -1, x.size(-1)))


def union(prob, eligible, slot):
    """Group occupancy. Non-members contribute log(1)=0, even for hard actions."""
    log_empty = torch.log1p(-prob.clamp(0., 1. - 1e-7)) * eligible[..., None]
    log_empty = torch.zeros_like(log_empty).scatter_add(1, slot[..., None].expand_as(prob), log_empty)
    return -torch.expm1(log_empty)


def ground(x):
    return (x[..., 7] + x[..., 9] + x[..., 10] + x[..., 11]) > .5


def cooldown(hand_prob, b):
    slot = b["slot"]
    up = b["up_owner"].bool().any(-1) & b["mask"]
    hit = ground(b["feats"]) & b["mask"]
    if "is_touch" in b:
        hit = hit & b["is_touch"].bool()
    pu, pg = (union(hand_prob, eligible, slot) for eligible in (up, hit))
    u, g = (slot.gather(1, b[k].long()) for k in ("pairs_u", "pairs_g"))
    same = (at(pu, u) * at(pg, g)).sum(-1)
    peak = b["pairs_peak_cm"].float().detach().clamp_min(14.8)
    start, land = (b[k].float().detach() for k in ("pairs_z_start_cm", "pairs_z_land_cm"))
    duration = 21. + 1250. * (F.relu(peak - start) / 260. + F.relu(peak - land) / 230.)
    deficit = F.relu(1. - b["pairs_dt_ms"].float() / duration).square()
    eligible = b["pairs_valid"] & b["pairs_feasible"].bool()
    weight = 1. + .5 * (b["pairs_dt_tick"] == 48).float()
    return avg(same * deficit * weight, eligible)


def reverse_cross(hand_prob, b):
    """Expected inverted left/right assignments in a chord without crossing cues."""
    x = b["feats"].float()
    valid = ground(x) & b["mask"]
    guide = (x[..., 19] > 0) | (x[..., 10] > 0) | (x[..., 15] != 0)
    if "guided_cross" in b:
        guide = guide | b["guided_cross"].bool()
    # A cue anywhere in a group protects the whole group. Atomically reduce by slot.
    slot = b["slot"]
    flags = torch.zeros_like(slot).scatter_add(1, slot, guide.long()).gather(1, slot)
    valid = valid & (flags == 0)
    left, right = hand_prob.unbind(-1)
    # Within sorted groups, non-overlapping notes are ordered by x.
    pair = valid[:, :, None] & valid[:, None, :] & (slot[:, :, None] == slot[:, None, :])
    pair = pair & (x[:, :, None, 4] <= x[:, None, :, 3]) & (x[:, :, None, 5] < x[:, None, :, 5])
    y = b["labels_hand"]
    # Teacher-directed crossing and deliberate upper/lower row separation are exempt.
    pair &= ~((y[:, :, None] == 1) & (y[:, None, :] == 0))
    row = b["labels_row"]
    pair &= ~((row[:, :, None] >= 0) & (row[:, None, :] >= 0) & (row[:, :, None] != row[:, None, :]))
    return avg(right[:, :, None] * left[:, None, :], pair)


def human_preferences(x, t, mask, slot, right, mode, palm, z, *, return_masks=False):
    """Same equations on Torch (training) and NumPy (finite differences).

    right and mode are probabilities. palm is normalized, z is in cm.
    Pair matrices use [batch, query, candidate]. No teacher fields enter.
    """
    numpy = isinstance(x, np.ndarray)
    xp = np if numpy else torch
    where = xp.where
    relu = (lambda a: np.maximum(a, 0.)) if numpy else F.relu
    def take(a, i):
        return np.take_along_axis(a, i, 1) if numpy else a.gather(1, i)

    def mean(a, valid):
        if not numpy:
            return avg(a, valid)
        axes = tuple(range(1, a.ndim))
        return (a * valid).sum(axes) / np.maximum(1, valid.sum(axes))

    valid = mask & (x[..., 14] < .5)
    mid = x[..., 5] * 16.
    palm = palm * 16.
    dt = t[:, :, None] - t[:, None, :]
    same = slot[:, :, None] == slot[:, None, :]
    earlier = (dt > 0) & ~same
    def previous(kind):
        # Find the preceding distinct beat, then the nearest branch in it.
        gap = xp.amin(where(earlier & kind[:, None, :], dt, 1.e8), -1)
        near = kind[:, None, :] & (dt == gap[..., None]) & earlier
        idx = where(near, abs(mid[:, :, None] - mid[:, None, :]), 100.).argmin(-1)
        return idx, gap

    def endpoints(edge, idx):
        # Both ends of every accepted edge, including the first beat.
        if numpy:
            ends = np.zeros_like(t)
            np.add.at(ends, (np.arange(len(t))[:, None], idx), edge)
        else:
            ends = torch.zeros_like(t).scatter_add(1, idx, edge.float())
        return edge | (ends > 0)

    # Count actual ground onsets: feature 22 also counts nearby AIR and mines.
    g = valid & ground(x)
    chord = same & g[:, None, :]
    left = mid < 8.
    lo = where(chord, x[:, None, :, 3], 1.)
    hi = where(chord, x[:, None, :, 4], 0.)
    width = (xp.amax(hi, -1) - xp.amin(lo, -1)) * 16.
    wide = (g & (x[..., 22] * 4 >= 3) & (chord.sum(-1) >= 3) & (width >= 10.)
            & (chord & left[:, None, :]).any(-1) & (chord & ~left[:, None, :]).any(-1))
    j, gap = previous(wide)
    repeat = wide & (gap <= 150.)
    brick = wide & (same & endpoints(repeat, j)[:, None, :]).any(-1)
    wrong = where(left, right, 1. - right)
    across = (brick & left)[:, :, None] & chord & ~left[:, None, :]
    same_hand = right[:, :, None]*right[:, None, :] + (1.-right[:, :, None])*(1.-right[:, None, :])
    # Soft re-strike: low at the attack and a lift at the nearest preceding
    # interior knot. Very short intervals have no observable interior knot.
    def striking(k):
        return where(left, z[:, :, k, 0], z[:, :, k, 1])
    low = striking(3)
    lift = where(gap >= 120., striking(1), striking(2))
    fresh = mean(relu(1. - lift + low), repeat & (gap > 40.))
    lbrick = (mean(2.*wrong + 1.-mode[..., 1] + .1*relu(low-3.), brick)
              + 2.*mean(same_hand, across) + .25*fresh)

    # A held AIR is active over its duration, even if no AIR token occurs
    # between ground strokes. Single AIRs need a second, distinct close beat.
    hold = valid & (x[..., 13] > .5)
    air = valid & (x[..., 12] > .5)
    dense = air & ((abs(dt) <= 180.) & (abs(dt) > 0) & air[:, None, :]).any(-1)
    duration = xp.expm1(x[..., 2] * math.log1p(4000.))
    active = hold[:, None, :] & (dt >= 0) & (dt <= duration[:, None, :])
    active = active | (dense[:, None, :] & (abs(dt) <= 180.))
    sweep = valid & ((x[..., 7] > .5) | (x[..., 11] > .5))
    candidate = sweep & active.any(-1)
    j, gap = previous(sweep)
    edge = candidate & take(candidate, j) & (gap <= 180.)
    locked = candidate & (same & endpoints(edge, j)[:, None, :]).any(-1)
    links = locked[:, :, None] & active
    # Pair opposite roles regardless of x. The same AIR can supervise many
    # strokes; distinct AIR owners are compared along the connected stream.
    air_used = links.any(1)
    seg_start = sweep & ~edge
    segment = seg_start.cumsum(1)
    owner_segment = xp.amax(where(links, segment[:, :, None], 0), 1)
    index = xp.arange(t.shape[1]) if numpy else torch.arange(t.shape[1], device=t.device)
    prior = (index[:, None] > index[None, :]) & air_used[:, None, :]
    a = xp.amax(where(prior, index[None, None, :], 0), -1)
    air_edge = air_used & prior.any(-1) & (owner_segment == take(owner_segment, a))
    ground_change = mean(abs(right-take(right, j)), edge)
    air_change = mean(abs(right-take(right, a)), air_edge)
    # Ground R implies raised L and vice versa. Use actual event knots,
    # never demand both palms up or penalize the ground hand for being low.
    short = relu(14.8 - z[:, :, 3]) / 14.8
    height = right * short[..., 0] + (1.-right) * short[..., 1]
    air_height = (1.-right) * short[..., 0] + right * short[..., 1]
    excess_travel = relu(abs(palm-take(palm, j)) - 1. - .04*gap)
    role = (2.*(ground_change + air_change) + 2.*mean(same_hand, links)
            + mean(1.-mode[..., 2] + height, locked) + mean(air_height, air_used)
            + .1*mean(excess_travel, edge))

    # Skip intervening non-slide events. One palm reaches 3.5 lanes either
    # side (V1: seven half-lanes), so two contact intervals may be 7 apart.
    slide = valid & (x[..., 10] > .5)
    j, gap = previous(slide)
    lo, hi = x[..., 3]*16., x[..., 4]*16.
    span = xp.maximum(lo-take(hi, j), take(lo, j)-hi)
    concurrent = x[..., 19]*4 >= 2
    # Do not time out an ongoing parallel passage merely because the next
    # sampled head is sparse. A known break in concurrency ends this chain.
    breaks = (valid & ~concurrent).cumsum(1)
    continuous_run = take(concurrent, j) & (breaks == take(breaks, j))
    continuing = (gap < 1.e8) & ((gap <= take(duration, j)) | (gap <= 220.) | continuous_run)
    fork = slide & concurrent & continuing & (span <= 7.)
    lfork = 2.*mean(abs(right-take(right, j)), fork)
    fast = slide & (gap <= 120.)
    triple = fast & take(fast, j)
    dx = palm - take(palm, j)
    turn = relu(-dx * take(dx, j))
    zigzag = 2.*mean(xp.log1p(turn), triple)
    costs = xp.stack((lbrick, role, lfork, zigzag), 1)
    masks = (brick, locked, fork, triple)
    if return_masks:
        return costs, masks
    counts = xp.stack(tuple(m.sum(1) for m in masks), 1)
    return costs, counts


class HeightPhysicsLoss(nn.Module if torch is not None else object):
    names = ("Lz", "Lbeam", "Lrange", "Lsmooth", "Lcool")

    def __init__(self, pos_weight=None, strategy_spec=None, tolerance=2., cross_weight=.1,
                 pref_weights=PREF_DEFAULTS):
        super().__init__()
        self.register_buffer("offsets", torch.tensor(OFFSETS, dtype=torch.float32))
        pw = torch.ones(6) if pos_weight is None else torch.as_tensor(pos_weight, dtype=torch.float32)
        self.register_buffer("pos_weight", pw.clamp(1., 12.))
        self.register_buffer("weights", torch.tensor([.5, .2, .1, .05, .4]))
        self.family = family_weights(strategy_spec)
        if len(pref_weights) != 4 or any(not math.isfinite(w) or w < 0 for w in pref_weights):
            raise ValueError("expected four finite nonnegative preference weights")
        self.register_buffer("pref_weights", torch.tensor(
            [w*self.family[k] for w, k in zip(pref_weights, PREF_FAMILIES)], dtype=torch.float32))
        self.tolerance, self.cross_weight = tolerance, cross_weight

    def components_v2(self, outputs, b, *, return_masks=False):
        return human_preferences(b["feats"].float(), b["event_ms"].float(), b["mask"], b["slot"],
                                 outputs[0].float().softmax(-1)[..., 1], outputs[2].float().sigmoid(),
                                 outputs[4].float()[..., 0], outputs[6].float(), return_masks=return_masks)

    def preference_cost(self, outputs, b, *, return_masks=False):
        prefs, masks = self.components_v2(outputs, b, return_masks=True)
        cost = (prefs * self.pref_weights).sum(1)
        if not return_masks:
            return cost
        # A zero multiplier also disables that term's imitation adjustment.
        return cost, tuple(m & (self.pref_weights[k] > 0.) for k, m in enumerate(masks))

    def _smooth(self, z, w, b):
        v = z.diff(dim=2) * (1000. / self.offsets.diff())[None, None, :, None]
        vw = torch.minimum(w[:, :, 1:], w[:, :, :-1])
        speed = avg(F.relu(v / 260. - 1.).square() + F.relu(-v / 230. - 1.).square(), vw)
        turn = avg((v.diff(dim=2) / 245.).square(), torch.minimum(vw[:, :, 1:], vw[:, :, :-1]))
        # Evaluate the later trajectory's knots on the earlier nonuniform grid.
        dt = b["event_ms"][:, 1:] - b["event_ms"][:, :-1]
        q = self.offsets + dt[..., None]
        hi = torch.searchsorted(self.offsets, q.contiguous()).clamp(1, len(OFFSETS)-1)
        lo = hi - 1
        alpha = ((q - self.offsets[lo]) / (self.offsets[hi] - self.offsets[lo])).clamp(0., 1.)
        def sample(x, idx):
            return x[:, :-1].gather(2, idx[..., None].expand(-1, -1, -1, 2))
        interp = torch.lerp(sample(z, lo), sample(z, hi), alpha[..., None])
        overlap = (dt[..., None] > 0) & (q <= self.offsets[-1])
        weight = torch.minimum(w[:, 1:], torch.minimum(sample(w, lo), sample(w, hi)))
        consistency = avg(F.smooth_l1_loss(interp, z[:, 1:], reduction="none") / 10.,
                          weight * overlap[..., None])
        return speed + .1 * turn + consistency

    def components(self, outputs, b, actions=None):
        z, logits = outputs[6].float(), outputs[7].float().unflatten(-1, (2, 6))
        w = b["valid_z"].float() * b["confidence"].float() * b["mask"][..., None, None]
        lz = avg(F.smooth_l1_loss(z, b["palm_z_cm"].float(), reduction="none", beta=1.) / 10., w)
        bits = ((b["ir_mask"].long()[..., None] >> torch.arange(6, device=z.device)) & 1).float()
        loss = F.binary_cross_entropy_with_logits(logits, bits, pos_weight=self.pos_weight, reduction="none")
        beam = avg(loss.mean(-1), w)
        blocked = -torch.expm1(F.logsigmoid(-logits).sum(-1))
        x = b["feats"].float()
        air = (x[..., 12] + x[..., 13]) > .5
        # Column 13 includes CRUSH. Without an explicit tag, require observed
        # consecutive occlusions, never invent an ACTION from an ambiguous bit.
        observed = b["ir_mask"] != 0
        hold = b.get("is_hold_body", (x[..., 13] > .5) & (x[..., 2] > 0)).bool()
        stay = hold[..., None, None] & observed
        ww = torch.minimum(w[:, :, 1:], w[:, :, :-1])
        continuous = stay[:, :, 1:] & stay[:, :, :-1]
        empty = (1. - blocked[:, :, :-1]) * (1. - blocked[:, :, 1:])
        beam = beam + .1 * avg(empty, continuous * ww)
        if "is_action" in b:
            action = b["is_action"].bool()[..., None, None]
            beam = beam + .1 * avg(F.relu(.25 - blocked.diff(dim=2).abs()), action * ww)
        penalty = (F.relu(14.8 - self.tolerance - z).square()
                   + F.relu(z - 31.7 - self.tolerance).square()) / 100.
        up = b["up_owner"].bool()
        # DOWN with unknown owner: use only hands with pre-event beam evidence.
        down = (air & (x[..., 16] < 0))[..., None] & observed[:, :, :3].any(2)
        future = (self.offsets >= 40) & (self.offsets <= 160)
        candidates = (up[:, :, None] & future[:, None]) | (down[:, :, None] & (self.offsets < 0)[:, None])
        valid = candidates & (w > 0)
        soft = (-penalty / .05).masked_fill(~valid, -1e9).softmax(2)
        reach = avg((soft * penalty).sum(2), (w * valid).amax(2))
        reach = reach + avg(penalty, w * stay)
        prob = outputs[0].float().softmax(-1) if actions is None else actions
        return torch.stack((lz, beam, reach, self._smooth(z, w, b), cooldown(prob, b)), 1)

    def forward(self, outputs, b, cool_scale=1., reduction="mean", *, return_masks=False):
        c = self.components(outputs, b)
        weighted = c * self.weights
        cost = weighted[:, :4].sum(1) + weighted[:, 4] * cool_scale
        cross = reverse_cross(outputs[0].float().softmax(-1), b)
        cost = cost * self.family["AIR"] + self.cross_weight * cross * self.family["TAP"]
        prefs, masks = self.preference_cost(outputs, b, return_masks=True)
        cost = cost + prefs
        result = cost if reduction == "none" else cost.mean()
        return (result, masks) if return_masks else result
