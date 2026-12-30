"""R1 Hybrid: learn when to preserve the solver and when to author a stroke.
No previous state_dict is loaded. The teacher's kinematics are loss targets only.
"""
from pathlib import Path
from collections import Counter
import argparse, hashlib, json, time
import torch
import numpy as np
from torch import nn
from torch.nn import functional as F
from r1 import chart, seed, hand_loss, decode, training_batch, OPS, GROUND

SEED=42173
# Joint anatomical templates avoid cross-head combinations absent in the
# vocabulary. No held-out class frequencies enter the fitting procedure.
VOCAB={'join':'23 34 45 234 2323','press':'1 2 3 4 5','sweep':'23 2 25 34 45',
       'palm':'2345 12345 234','beat':'234 23 34','flick':'234 23 45 34 1 15 5 2345',
       'palm_flick':'12345 2345','air_wave':'3 23 2 234 2345','air_hold':'3 23 2','glide':'5'}
PATCH=[('keep','')]+[(s,d) for s,ds in VOCAB.items() for d in ds.split()]
N=len(PATCH)
def sha(raw):return hashlib.sha256(raw).hexdigest()

def inputs(rows,flip=False):
    c=chart(rows,flip,merge_air=False)
    # Keep original event order mapped explicitly; the same-time ground/AIR
    # hand is shared after decoding. Independent aerial handoffs stay free.
    assert len(c['order'])==len(rows)
    allowed=np.zeros((len(rows),N),bool);allowed[:,0]=True
    for k,(op,_) in enumerate(PATCH[1:],1):
        if op=='glide':allowed[:,k]=[rows[i][6]=='slide' for i in c['order']]
        else:allowed[:,k]=~c['illegal'][:,OPS.index(op)]
    c['illegal']=~allowed
    return c

def frame_targets(part,lo,hi,flip):
    # Average all 120 Hz samples per time bin. Clip at the next block so
    # validation body motion is never used as an adjacent training label.
    ar=np.asarray(part['frames'],dtype=np.float64)
    def side(b):
        x,z,pad,ir,digits=ar[:,b:b+5].T
        return np.column_stack([(x-8)/8*(-1 if flip else 1),z/24,pad!=0,ir!=0,
            *[(digits.astype('int64')>>d)&1 for d in range(5)]])
    v=np.hstack([side(5),side(0)] if flip else [side(0),side(5)])
    S=np.vstack([np.zeros(v.shape[1]),v.cumsum(axis=0)])
    rows=part['x']
    start=0 if lo==0 else int(np.ceil(.12*rows[lo][2]))
    stop=len(v) if hi==len(rows) else int(np.ceil(.12*rows[hi][2]))
    a=np.array([r[2] for r in rows[lo:hi]])
    e=np.array([r[3] for r in rows[lo:hi]])
    nxt=np.array([rows[min(i+1,len(rows)-1)][2] for i in range(lo,hi)])
    ranges=[(a-60,a-15),(a-15,a+18),(a+18,a+60),(a+60,a+125),
            (a,np.maximum(a+10,nxt)),(e-22,e+33)]
    def pool(l,r):
        i=np.clip(np.rint(l*.12).astype(int),start,stop-1)
        j=np.minimum(np.maximum(i+1,np.rint(r*.12).astype(int)),stop)
        return (S[j]-S[i])/(j-i)[:,None]
    return np.hstack([pool(l,r) for l,r in ranges]).astype(np.float32)

def examples(data,cache,plan):
    blocks=[]
    for key,l,r,fold in plan:
        item=data[key]
        for flip in (False,True):
            c=cache[key,flip]
            i,j=c['t'].searchsorted([item['x'][l][2]-1500,item['x'][r-1][2]+1500.01])
            y=np.full((j-i,2),-1,np.int64)
            vc=frame_targets(item,l,r,flip)
            motion=np.zeros((j-i,vc.shape[-1]),np.float32)
            for index in range(l,r):
                label=item['y'][index]
                if not label:continue
                a=c['mapping'][index]-i
                assert 0<=a<j-i
                hand,op,digits,kept=label
                if hand in ('L','R'): y[a,0]=int(hand=='R')^int(flip)
                code=0 if kept else PATCH.index((op,digits))
                assert not c['illegal'][i+a,code],(key,index,code)
                y[a,1]=code
                motion[a]=vc[index-l]
            blocks.append((key,fold,(c['x'][i:j],c['e'][i:j],c['illegal'][i:j],y,1.,motion)))
    return blocks

class Hybrid(nn.Module):
    def __init__(self,d,aux):
        super().__init__()
        self.gru=nn.GRU(d,74,2,dropout=.16,batch_first=True,bidirectional=True)
        self.local=nn.Sequential(nn.Linear(d,96),nn.SiLU())
        self.mix=nn.Sequential(nn.Linear(244,128),nn.LayerNorm(128),nn.SiLU(),nn.Dropout(.16))
        self.hand=nn.Linear(128,1)
        self.edges=nn.Linear(7,4,bias=False)
        self.patch=nn.Linear(128,N)
        self.preserve=nn.Linear(128,1)
        self.motion=nn.Linear(128,aux)
    def forward(self,x,e):
        h=self.mix(torch.cat([self.gru(x)[0],self.local(x)],-1))
        logits=self.hand(h)
        t=self.edges(e).unflatten(-1,(2,2))*e[:,:,0:1,None]
        t[:,0]=0
        return torch.cat([-logits,logits],-1),t,self.patch(h),self.preserve(h).squeeze(-1),self.motion(h)

def fit(samples,device,epochs,s):
    seed(s)
    x,e,mask,y,_=training_batch(samples,device)
    motion=torch.as_tensor(np.stack([np.pad(ex[-1],[(0,x.shape[1]-len(ex[-1])),(0,0)]) for ex in samples]),device=device)
    net=Hybrid(x.shape[-1],motion.shape[-1]).to(device)
    opt=torch.optim.AdamW(net.parameters(),lr=.0035,weight_decay=.016)
    sched=torch.optim.lr_scheduler.CosineAnnealingLR(opt,epochs,eta_min=.00022)
    valid=e[:,:,0]>0
    hand=y[:,:,0];action=y[:,:,1]
    seen=action>=0
    freq=torch.bincount(action[seen],minlength=N).float()/2
    weights=(1-.993**freq.clamp(min=1)).rsqrt().clamp(max=2.4)
    # One vote to keep, or to consider a manual edit. No supervision on
    # an explicitly unverified edit, or labels outside a training block.
    for epoch in range(epochs):
        net.train()
        u,t,p,k,z=net(x,e)
        ch=hand_loss(u,t,valid,hand).sum()/((hand>=0).sum())
        ce=F.cross_entropy(p.masked_fill(mask,-1e4)[seen],action[seen],weight=weights)
        ck=F.binary_cross_entropy_with_logits(k[seen],(action[seen]==0).float())
        mo=F.smooth_l1_loss(z[seen],motion[seen],beta=.15)
        loss=ch+ce+.65*ck+1.5*mo
        opt.zero_grad(set_to_none=True);loss.backward()
        nn.utils.clip_grad_norm_(net.parameters(),1.5)
        opt.step();sched.step()
    assert torch.isfinite(loss).item()
    return net.eval(),[round(a.item(),6) for a in (ch,ce,ck,mo)]

@torch.no_grad()
def infer(model,c):
    device=next(model.parameters()).device
    x,e=[torch.as_tensor(c[k],device=device)[None] for k in ['x','e']]
    u,t,p,g,z=model(x,e)
    hands=decode(u[0].cpu().numpy(),t[0].cpu().numpy())
    probs=p[0].masked_fill(torch.as_tensor(c['illegal'],device=device),-1e4).softmax(-1)
    gates=(.5*g[0].sigmoid()+.5*probs[:,0]).cpu().numpy()
    values,codes=probs[:,1:].max(-1)
    codes=(codes+1).cpu().tolist();values=values.cpu().tolist()
    result=[]
    for q in c['mapping']:
        op,dig=PATCH[codes[q]]
        h='BOTH' if dig=='2323' else 'LR'[hands[q]]
        result.append([h,op,dig,round(float(gates[q]),6),round(values[q],6)])
    return result

def make_result(root,epochs,device):
    start=time.time()
    raw=(root/'hybrid.json').read_bytes()
    dataset=json.loads(raw)
    data=dataset['train'];plan=dataset['plan']
    assert sha(raw)==json.loads((root/'manifest.json').read_text())['sha256']
    assert set(data).isdisjoint(dataset['stress']) and len(dataset['stress'])==10
    cache={(k,m):inputs(v['x'],m) for k,v in data.items() for m in (False,True)}
    B=examples(data,cache,plan)
    targets=sum((b[3][:,1]>=0).sum() for _,_,b in B)
    kept=sum((b[3][:,1]==0).sum() for _,_,b in B)
    assert (targets,kept)==(6740,3082)
    print('authored',int((targets-kept)//2),'approved unchanged',int(kept//2),'frames',sum(len(p['frames']) for p in data.values()),flush=True)
    report=dict(data=sha(raw),seed=SEED,epochs=epochs,folds=[],device=torch.cuda.get_device_name(0),torch=str(torch.__version__))
    oof={k:[None]*len(v['x']) for k,v in data.items()}
    transfer={}
    for f in range(5):
        xs=[b for _,g,b in B if g!=f]
        net,loss=fit(xs,device,epochs,SEED+f)
        for k in data:
            out=infer(net,cache[k,False])
            for key,l,r,g in plan:
                if k==key and f==g:
                    assert all(a is None for a in oof[k][l:r])
                    oof[k][l:r]=out[l:r]
        report['folds'].append(loss)
        print('fold',f,'loss',loss,round(time.time()-start,1),'s',flush=True)
    for k in data:
        assert all(oof[k])
        net,_=fit([b for key,_,b in B if key!=k],device,epochs,SEED+15)
        transfer[k]=infer(net,cache[k,False])
        print('unseen song',k,round(time.time()-start,1),'s',flush=True)
    net,report['loss']=fit([b for _,_,b in B],device,epochs,SEED+30)
    report['params']=sum(a.numel() for a in net.parameters())
    path=root/'hybrid.pt'
    torch.save(dict(weights=net.state_dict(),actions=PATCH,dim=net.gru.input_size,
                    aux=net.motion.out_features,data=sha(raw),seed=SEED+30),path)
    report['weights']=sha(path.read_bytes())
    # No fit, tuning, or scoring on stress charts. No materialized backfill.
    result=dict(oof=oof,transfer=transfer,stress={k:infer(net,inputs(v['x'])) for k,v in dataset['stress'].items()})
    report['seconds']=round(time.time()-start,2)
    for key,obj in [('metrics',report),('predictions',result)]:
        (root/(key+'.json')).write_text(json.dumps(obj,separators=(',',':')))
    print('frozen',report['params'],report['weights'],report['seconds'],flush=True)

def load_model(root):
    path=root/'hybrid.pt'
    log=json.loads((root/'metrics.json').read_text())
    assert sha(path.read_bytes())==log['weights']
    ck=torch.load(path,map_location='cpu',weights_only=True)
    assert ck['actions']==PATCH and ck['data']==log['data']
    net=Hybrid(ck['dim'],ck['aux'])
    net.load_state_dict(ck['weights'],strict=True)
    return net.eval()

if __name__=='__main__':
    arg=argparse.ArgumentParser()
    arg.add_argument('--root',type=Path,default=Path('.'))
    arg.add_argument('--check',action='store_true')
    arg.add_argument('--epochs',type=int,default=78)
    a=arg.parse_args()
    torch.set_num_threads(2)
    if a.check:
        d=json.loads((a.root/'hybrid.json').read_bytes())
        data=d['train']
        cache={(k,m):inputs(v['x'],m) for k,v in data.items() for m in (False,True)}
        batches=examples(data,cache,d['plan'])
        print('targets',sum(int((b[3][:,1]>=0).sum()) for k,g,b in batches)//2)
        print('masks',Counter(int((b[3][:,1]>=0).sum()) for k,g,b in batches).total())
        assert all(np.isfinite(b[-1]).all() for k,g,b in batches)
        n,d=batches[0][2][0].shape
        fake=(np.zeros((5,d),np.float32),np.ones((5,7),np.float32),np.zeros((5,N),bool),
              np.array([[0,1],[1,0],[-1,-1],[1,0],[0,1]]),1.,np.zeros((5,108),np.float32))
        net,loss=fit([fake],'cpu',1,SEED)
        print('synthetic test',loss,'size',sum(v.numel() for v in net.parameters()))
    else:
        assert not (a.root/'hybrid.pt').exists()
        assert torch.cuda.is_available() and 'L4' in torch.cuda.get_device_name(0)
        make_result(a.root,a.epochs,'cuda')
