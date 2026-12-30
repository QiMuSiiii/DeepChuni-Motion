"""Full-view V4-R1. Supervision is sparse. Only chart geometry enters features."""
import argparse, hashlib, json, math, random, time
from collections import Counter, defaultdict
from pathlib import Path
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

OPS = ['join','press','sweep','palm','beat','flick','palm_flick','air_wave','air_hold']
DIG = ['23','1','2','3','4','5','234','2345','12345','34','45','25','15']
GROUND = ('tap','hold','slide','flick')
LEGAL = {'tap':[0,1,2,3,4,5,6], 'hold':[0,1,3,4], 'slide':[0,1,3,4],
         'flick':[5,6], 'air':[7], 'airaction':[7]}
PADS = [['23','34','45','234'],list('12345'),['2','23','25','34','45'],
        ['2345','12345','234'],['234','23','34'],DIG,['12345','2345'],DIG,DIG]
MASK = torch.tensor([[d not in allowed for d in DIG] for allowed in PADS])
AIR = ['up','down','upleft','upright','downleft','downright']
SEED=7311
def seed(s):
    np.random.seed(s); random.seed(s); torch.manual_seed(s)

def chart(rows,flip=False):
    # Shared instantaneous ground attachments become one hand variable.
    # AIR-HOLD heads, mid-air handoffs and ground tails stay independent.
    units=[]; pos={}; attached={}; owner={}
    for i,row in enumerate(rows):
        ident,m,t,e,l,r,k,ex,dr,parent,el,er,c,mine,nodes=row
        pos[ident]=i
        if flip:
            l,r,el,er=15-r,15-l,15-er,15-el
            if dr: dr=dr.replace('left','@').replace('right','left').replace('@','right')
        units.append(dict(i=i,t=t,e=e,l=l,r=r+1,x=(l+r+1)/2,w=r+1-l,k=k,ex=ex,dr=dr,
                          parent=parent,tail=(el+er+1)/2,cn=c,mine=mine,nodes=nodes))
    for u in units:
        p=pos.get(u['parent'])
        if p is None or u['k']!='air': continue
        if units[p]['k'] in GROUND and units[p]['t']==u['t']:
            owner[u['i']]=p;attached[p]=u
    order=sorted((i for i in range(len(rows)) if i not in owner),
                 key=lambda i:(units[i]['t'],units[i]['x']*(-1 if flip else 1),i))
    a=[units[i] for i in order]; ix={i:q for q,i in enumerate(order)}
    mapping=[ix[owner.get(i,i)] for i in range(len(rows))]
    X=[]; E=[]; legal=[]
    times=np.array([u['t'] for u in a])
    for j,u in enumerate(a):
        t,x,k=u['t'],u['x'],u['k']; d=u['e']-t
        def bound(q): return int(np.searchsorted(times,q))
        chord=a[bound(t):bound(t+.01)]
        live=[v for v in active if v['e']>=t] if j else []
        active=live+([u] if d>0 else [])
        spans=[v for v in live if v['t']<t]
        dx=u['tail']-x
        dr=attached.get(u['i'],u)['dr']
        lo=min(v['l'] for v in chord);hi=max(v['r'] for v in chord)
        left=sum(v['x']<x for v in chord);right=sum(v['x']>x for v in chord)
        f=[(x-8)/4,(u['l']-8)/8,(u['r']-8)/8,u['w']/4,dx/8,u['ex'],
           math.log1p(d/50),min(u['cn'],8)/4,u['mine']/16,u['i'] in attached,
           u['parent'] is not None,left,right,(hi-lo)/16,len(chord)-1,
           (x-8)/4 if len(chord)>1 else 0]
        f+=[k==s for s in (*GROUND,'air','airhold','airslide','crush')]
        f+=[dr==q for q in AIR]
        f+=[len(spans),sum(v['k'] not in GROUND for v in spans),
            sum(v['x']<x for v in spans),sum(v['x']>x for v in spans),
            min([abs(v['x']-x) for v in spans]+[16])/8]
        for radius in (150,400):
            f.extend([(j-bound(t-radius))/5,(bound(t+radius)-j)/5])
        for delta in (-3,-2,-1,1,2,3):
            if not 0<=j+delta<len(a):
                f.extend([0]*6);continue
            v=a[j+delta]; gap=abs(v['t']-t)
            f.extend([math.exp(-gap/160),min(2,gap/140),(v['x']-x)/6,
                      min(v['r'],u['r'])>max(v['l'],u['l']),v['k'] in GROUND,v['ex']])
        X.append(f)
        v=a[max(j-1,0)];gap=t-v['t'];dist=abs(x-v['x'])
        E.append([1,gap<1,math.exp(-gap/95),dist/6,dist<1,dist>=4 and gap<95,v['e']>t])
        legal.append([a0 not in LEGAL.get(k,[8]) for a0 in range(len(OPS))])
    return dict(x=np.array(X,np.float32),e=np.array(E,np.float32),illegal=np.array(legal),
                owner=owner,order=order,mapping=mapping,t=times)

def targets(c,labels,flip=False):
    y=np.full((len(c['order']),3),-1,np.int64)
    for i,label in enumerate(labels):
        if label is None: continue
        h,op,dig=label;q=c['mapping'][i]
        if h in ('L','R'):
            h=int(h=='R')^int(flip)
            if y[q,0]>=0: assert y[q,0]==h,('AIR conflict',i)
            y[q,0]=h
        if i in c['owner']:continue
        if op in OPS:
            o=OPS.index(op);assert not c['illegal'][q,o],(i,op)
            y[q,1]=o
            if dig in DIG:
                assert dig in PADS[o],(i,op,dig)
                y[q,2]=DIG.index(dig)
    return y

def blocks(rows):
    groups=[];start=0;bar=rows[0][1];until=-1
    for j,r in enumerate(rows):
        if r[1]>=bar+4 and r[2]>until and j>start:
            groups.append((start,j));start=j;bar=r[1]
        until=max(until,r[3])
    return groups+[(start,len(rows))]

def split(data):
    # Group exact repeated geometry (including reflection) before stratification.
    batches=defaultdict(list); totals=Counter()
    for key,part in data.items():
        for l,r in blocks(part['x']):
            rows=part['x'][l:r]
            def fingerprint(m):
                return tuple(sorted((round(a[2]-rows[0][2]),round(a[3]-a[2]),
                            15-a[5] if m else a[4],a[5]-a[4],a[6],a[7]) for a in rows))
            group=min(fingerprint(0),fingerprint(1))
            cnt=Counter(v[1] for v in part['y'][l:r] if v)
            cnt['chart'+key]=sum(cnt.values());cnt['blocks']=1
            totals.update(cnt);batches[group].append((key,l,r,cnt))
    bins=[Counter() for _ in range(5)]; result=[]
    def summary(g):
        count=Counter()
        for k,l,r,c in g:count.update(c)
        return count
    for g in sorted(batches.values(),key=lambda g:-sum(n/totals[k] for k,n in summary(g).items())):
        counts=summary(g)
        fold=min(range(5),key=lambda f:sum((2*bins[f][k]+v)*v/totals[k]**2 for k,v in counts.items()))
        bins[fold].update(counts)
        result.extend((key,l,r,fold) for key,l,r,_ in g)
    return sorted(result),bins

def logz(unary,trans,valid):
    # Associative log-semiring reduction. The dummy left state contributes log(2)
    # to both partitions. A masked step is the identity, not a fake left stroke.
    score=trans+unary.unsqueeze(-2)
    eye=unary.new_tensor([[0,-1e4],[-1e4,0]])
    score=torch.where(valid[:,:,None,None],score,eye)
    while score.shape[1]>1:
        if score.shape[1]%2:score=torch.cat([score,eye.expand(len(score),1,2,2)],1)
        a,b=score[:,::2],score[:,1::2]
        score=torch.logaddexp(a[:,:,:,0,None]+b[:,:,None,0,:],a[:,:,:,1,None]+b[:,:,None,1,:])
    return torch.logsumexp(score[:,0].flatten(1),1)

def hand_loss(u,t,valid,y):
    ev=torch.arange(2,device=u.device)
    known=(y>=0).unsqueeze(-1)&(ev!=y.unsqueeze(-1))
    z=logz(torch.cat([u,u.masked_fill(known,-1e4)]),t.repeat(2,1,1,1),valid.repeat(2,1))
    a,b=z.chunk(2)
    return a-b

class Model(nn.Module):
    def __init__(self,d,net):
        super().__init__();self.net=net
        self.transition=nn.Linear(7,4,bias=False)
        if net:
            self.encoder=nn.GRU(d,76,num_layers=2,batch_first=True,dropout=.18,bidirectional=True)
            self.state=nn.Sequential(nn.Linear(152+d,96),nn.SiLU(),nn.Dropout(.18))
            self.hand=nn.Linear(96,1)
            self.op=nn.Linear(96,len(OPS))
            self.finger=nn.Linear(96,len(OPS)*len(DIG))
        else:self.hand=nn.Linear(40,1)
    def forward(self,x,e):
        if self.net:
            h=self.state(torch.cat([self.encoder(x)[0],x],-1))
            op=self.op(h);digit=self.finger(h).unflatten(-1,(len(OPS),len(DIG)))
        else:
            # Relative position of neighbours is important to the linear hand baseline.
            h=torch.cat([x[:,:,:34],x[:,:,41::6]],-1)
            op=digit=None
        p=self.hand(h)
        tr=self.transition(e).unflatten(-1,(2,2))
        tr=tr*e[:,:,0:1,None]
        tr[:,0]=0
        return torch.cat([-p,p],-1),tr,op,digit

def training_batch(examples,device):
    width=max(len(v[0]) for v in examples)
    def pad(i,value):
        return torch.tensor(np.stack([np.pad(v[i],[(0,width-len(v[i])),(0,0)],constant_values=value)
                            for v in examples]),device=device)
    x,e,illegal,y=pad(0,0),pad(1,0),pad(2,False),pad(3,-1)
    w=torch.tensor([v[4] for v in examples],device=device)
    return x,e,illegal,y,w

def make_examples(data,cache,plan,exclude=None,held=None):
    examples=[]
    for key,l,r,fold in plan:
        if fold==exclude or key==held:continue
        part=data[key];labels=part['y']
        if not any(labels[l:r]): continue
        pure=all(a is None or a[1]=='join' for a in labels[l:r])
        weight=.4 if key=='3-2' and pure else 1.
        for flip in (False,True):
            c=cache[key,flip]
            # Only the core segment receives supervision; the halo is geometry-only.
            i,j=c['t'].searchsorted([part['x'][l][2]-1500,part['x'][r-1][2]+1500.01])
            sparse=[None]*len(labels);sparse[l:r]=labels[l:r]
            y=targets(c,sparse,flip)[i:j]
            if not np.any(y>=0):continue
            examples.append((c['x'][i:j],c['e'][i:j],c['illegal'][i:j],y,weight))
    return examples

def fit(examples,net,device,epochs,s):
    seed(s)
    x,e,illegal,y,w=training_batch(examples,device)
    model=Model(x.shape[-1],net).to(device)
    opt=torch.optim.AdamW(model.parameters(),lr=.003 if net else .07,weight_decay=.012)
    sched=torch.optim.lr_scheduler.CosineAnnealingLR(opt,epochs,eta_min=.00025 if net else .005)
    val=e[:,:,0]>0;hand=y[:,:,0]; op=y[:,:,1];dig=y[:,:,2]
    norm=((hand>=0)*w[:,None]).sum().clamp(min=1)
    cm=MASK.to(device);freq=torch.bincount(op[op>=0],minlength=len(OPS)).float()/2
    # Temper rare classes; do not turn singletons into a majority.
    cb=(1-.995**freq.clamp(min=1)).rsqrt().clamp(max=4)
    classes=(op>=0)&(op<7);fmask=dig>=0
    ii,jj=torch.where(fmask)
    for ep in range(epochs):
        opt.zero_grad(set_to_none=True)
        u,t,a,b=model(x,e)
        loss=(hand_loss(u,t,val,hand)*w).sum()/norm
        if net:
            ll=F.cross_entropy(a.masked_fill(illegal,-1e4).transpose(1,2),op,weight=cb,reduction='none',ignore_index=-1)
            loss=loss+.75*(ll*w[:,None]).sum()/((classes*cb[op.clamp(min=0)])*w[:,None]).sum().clamp(min=1)
            d=b.masked_fill(cm,-1e4)[ii,jj,op[ii,jj]]
            dl=F.cross_entropy(d,dig[ii,jj],reduction='none')
            loss=loss+.60*(dl*w[ii]).sum()/w[ii].sum()
        loss.backward()
        nn.utils.clip_grad_norm_(model.parameters(),1.5)
        opt.step();sched.step()
    assert math.isfinite(loss.item())
    # Linear hand CRF uses class-conditional training neighbours for the other tasks.
    if not net:
        model.bank=(x[op>=0],op[op>=0],dig[op>=0])
    return model.eval()

def decode(u,t):
    p=u[0];back=[]
    for i in range(1,len(u)):
        z=p[:,None]+t[i]
        back.append(np.argmax(z,axis=0));p=z.max(0)+u[i]
    path=[int(np.argmax(p))]
    for b in reversed(back):path.append(int(b[path[-1]]))
    return path[::-1]

@torch.no_grad()
def predict(model,c,clamps=None):
    device=next(model.parameters()).device
    x,e=[torch.as_tensor(c[k],device=device) for k in ['x','e']]
    u,t,o,d=model(x[None],e[None])
    u=u[0].cpu().numpy();t=t[0].cpu().numpy()
    if clamps is not None:
        for i,lab in enumerate(clamps):
            if lab and lab[0] in ('L','R'):
                u[c['mapping'][i],int(lab[0]=='L')]=-1e4
    hand=decode(u,t)
    if not model.net:
        bx,bo,bd=model.bank
        # Separate, non-parametric prototype baseline. No H20 inputs.
        order=torch.cdist(x,bx)
        order.masked_fill_(torch.as_tensor(c['illegal'],device=device)[:,bo],1e4)
        dist,idx=order.topk(min(13,len(bo)),largest=False)
        p=(-dist*2).softmax(-1)
        oscore=torch.zeros(len(x),len(OPS),device=device).scatter_add_(1,bo[idx],p)
        op=oscore.argmax(1)
        ds=torch.zeros(len(x),len(DIG),device=device)
        ds.scatter_add_(1,bd[idx].clamp(min=0),p*(bo[idx]==op[:,None])*(bd[idx]>=0))
        digits=ds.masked_fill(MASK.to(device)[op],-1).argmax(1)
    else:
        oscore=o[0].masked_fill(torch.as_tensor(c['illegal'],device=device),-1e4).softmax(-1)
        op=oscore.argmax(1)
        ds=d[0,torch.arange(len(x),device=device),op].masked_fill(MASK.to(device)[op],-1e4).softmax(-1)
        digits=ds.argmax(1)
    prob=oscore.max(1).values.cpu().tolist()
    op=op.cpu().tolist();digits=digits.cpu().tolist()
    result=[]
    for i,q in enumerate(c['mapping']):
        sub,dig=OPS[op[q]],DIG[digits[q]]
        if i in c['owner']:sub,dig='air_wave','3'
        row=['LR'[hand[q]],sub,dig,round(prob[q],5)]
        if clamps is not None and clamps[i]:row=list(clamps[i])+[1.]
        result.append(row)
    return result

def metrics(p,y):
    pairs=[(a,b) for k,v in y.items() for a,b in zip(p[k],v['y']) if b]
    score={'n':len(pairs)}
    for key,i in [('hands',0),('technique',1),('fingers',2)]:
        # Finger exact match includes the hand, as in the label schema.
        score[key]=sum(a[i]==b[i] and (i!=2 or a[0]==b[0]) for a,b in pairs)
    score['edits']=sum(a[:3]!=b for a,b in pairs)
    score['classes']={}
    for op in OPS[:7]:
        tp=sum(a[1]==op==b[1] for a,b in pairs)
        pred=sum(a[1]==op for a,b in pairs);n=sum(b[1]==op for a,b in pairs)
        score['classes'][op]=[tp,pred,n,round(2*tp/max(1,n+pred),5)]
    score['macro']=round(sum(q[-1] for q in score['classes'].values())/7,5)
    return score

def summary(s):
    return [s['n'],s['hands'],s['fingers'],s['edits'],s['macro'],s['classes']['press'][-1]]

def run(root,device,epochs):
    seed(SEED);start=time.time(); torch.set_num_threads(2)
    blob=(root/'input.json').read_bytes()
    sha=hashlib.sha256(blob).hexdigest()
    assert sha==json.loads((root/'sources.json').read_text())['sha256']
    data=json.loads(blob)['train']
    cache={(k,m):chart(v['x'],m) for k,v in data.items() for m in (False,True)}
    plan,bins=split(data)
    oof={a:{k:[None]*len(v['x']) for k,v in data.items()} for a in ['linear','neural']}
    report={'sha256':sha,'epochs':epochs,'seed':SEED,'plan':plan,'bins':bins,
            'device':torch.cuda.get_device_name(0) if device=='cuda' else 'cpu','folds':[],'transfer':{}}
    print('grouped blocks',len(plan),'verified per fold',[sum(b[k] for k in OPS) for b in bins],flush=True)
    for f in range(5):
        xs=make_examples(data,cache,plan,exclude=f)
        val={k:{'y':[None]*len(v['x'])} for k,v in data.items()}
        for k,l,r,g in plan:
            if g==f:val[k]['y'][l:r]=data[k]['y'][l:r]
        fold={}
        for name in oof:
            net=name=='neural'
            model=fit(xs,net,device,epochs if net else 70,SEED+f)
            report[name+'Params']=sum(a.numel() for a in model.parameters())
            for k in data:
                pred=predict(model,cache[k,False])
                for key,l,r,g in plan:
                    if k==key and f==g:oof[name][k][l:r]=pred[l:r]
            fold[name]=metrics(oof[name],val)
        report['folds'].append(fold)
        print('fold',f,summary(fold['neural']),'elapsed',round(time.time()-start,1),flush=True)
    report['oof']={k:metrics(v,data) for k,v in oof.items()}
    for name,v in oof.items():
        assert all(x is not None for a in v.values() for x in a)
        print(name,summary(report['oof'][name]),flush=True)
    for k,v in data.items():
        xs=make_examples(data,cache,plan,held=k)
        model=fit(xs,True,device,epochs,SEED+10)
        report['transfer'][k]=metrics({k:predict(model,cache[k,False])},{k:v})
        print('held out',k,summary(report['transfer'][k]),flush=True)
    xs=make_examples(data,cache,plan)
    final=fit(xs,True,device,epochs,SEED+20)
    weight=root/'r1.pt'
    torch.save(dict(model=final.state_dict(),ops=OPS,digits=DIG,dim=xs[0][0].shape[1],
                    seed=SEED+20,dataHash=sha),weight)
    report['weightSha256']=hashlib.sha256(weight.read_bytes()).hexdigest()
    # No validation-time score search, no gradient or model selection on Stress-10.
    out={'oof':oof,'infill':{k:predict(final,cache[k,False],v['y']) for k,v in data.items()}}
    out['stress']={k:predict(final,chart(v['x'])) for k,v in json.loads(blob)['stress'].items()}
    report['seconds']=round(time.time()-start,2)
    for file,obj in [('predictions.json',out),('training.json',report)]:
        (root/file).write_text(json.dumps(obj,separators=(',',':')))
    print('frozen',report['weightSha256'],report['seconds'],flush=True)

def selftest(root):
    import itertools
    seed(SEED)
    u=torch.randn(2,5,2);t=torch.randn(2,5,2,2);t[:,0]=0
    valid=torch.tensor([[1,1,1,1,1],[1,1,1,0,0]],dtype=torch.bool)
    y=torch.tensor([[0,-1,1,-1,0],[-1,-1,-1,-1,-1]])
    calc=hand_loss(u,t,valid,y)
    for i,n in enumerate([5,3]):
        paths=list(itertools.product(range(2),repeat=n))
        e=torch.tensor([sum(u[i,j,h]+t[i,j,p[j-1],h] for j,h in enumerate(p)) for p in paths])
        ok=[all(y[i,j]<0 or y[i,j]==h for j,h in enumerate(p)) for p in paths]
        assert torch.allclose(calc[i],torch.logsumexp(e,0)-torch.logsumexp(e[ok],0),atol=2e-5)
        assert list(paths[int(e.argmax())])==decode(u[i,:n].numpy(),t[i,:n].numpy())
    data=json.loads((root/'input.json').read_bytes())['train']
    cache={(k,m):chart(v['x'],m) for k,v in data.items() for m in (False,True)}
    plan,bins=split(data);print('folds',len(plan),[dict(b) for b in bins])
    for k,v in data.items():
        c=cache[k,False];y=targets(c,v['y'])
        print(k,c['x'].shape,'labels',int((y[:,0]>=0).sum()))
        assert np.isfinite(c['x']).all()
        assert sum(r-l for key,l,r,f in plan if key==k)==len(v['x'])
    batch=make_examples(data,cache,plan,exclude=0)
    print('batch',len(batch),'max',max(len(x[0]) for x in batch))
    # Tiny synthetic gradient/decoding check. No real chart is fitted here.
    fake=(np.zeros((4,75),np.float32),np.ones((4,7),np.float32),np.zeros((4,9),bool),
          np.array([[0,0,0],[-1,-1,-1],[1,1,2],[0,0,0]],np.int64),1.)
    mini=dict(x=fake[0],e=fake[1],illegal=fake[2],mapping=list(range(4)),owner={})
    for net in (False,True):
        assert len(predict(fit([fake],net,'cpu',1,SEED),mini))==4
        model=Model(batch[0][0].shape[1],net).eval()
        x,e,*_=training_batch(batch[:2],'cpu')
        with torch.no_grad():assert model(x,e)[0].shape==(*x.shape[:2],2)
        print('parameters',sum(a.numel() for a in model.parameters()))

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--root',type=Path,default=Path('.'))
    parser.add_argument('--epochs',type=int,default=64)
    parser.add_argument('--check',action='store_true')
    args=parser.parse_args()
    if args.check:selftest(args.root)
    else:
        assert torch.cuda.is_available() and 'L4' in torch.cuda.get_device_name(0)
        run(args.root,'cuda',args.epochs)
