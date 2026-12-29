"""All masks here use True = visible, unlike MultiheadAttention."""
import torch


def build_causal_lookahead_mask(attn_mask, event_ms, lookahead_ms):
    """[B,T,T], native opset 17 ops. Do not reuse a positive budget per layer."""
    t = event_ms.float()
    limit = t[:, :, None] + lookahead_ms.float()[:, None, None] + 1e-3
    index = torch.arange(t.shape[1], device=t.device)
    diagonal = index[:, None] == index[None, :]
    return attn_mask[:, None, :] & ((t[:, None, :] <= limit) | diagonal[None])
