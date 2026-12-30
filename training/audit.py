"""Read frozen CPU weights, check clamps and fold membership, save a review CSV."""
from collections import Counter
from pathlib import Path
import argparse, csv, hashlib, json
import torch
from r1 import chart, Model, OPS, DIG, predict, metrics

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def verify(root):
    def load(name):
        return json.loads((root/name).read_text(encoding='utf-8'))
    torch.set_num_threads(2)
    meta=load('sources.json')
    data=load('input.json')['train']
    preds=load('predictions.json')
    report=load('training.json')
    assert meta['sha256']==report['sha256']==sha(root/'input.json')
    assert sha(root/'r1.pt')==report['weightSha256']
    ck=torch.load(root/'r1.pt',map_location='cpu',weights_only=True)
    assert ck['dataHash']==meta['sha256'] and ck['digits']==DIG and ck['ops']==OPS
    model=Model(ck['dim'],True)
    model.load_state_dict(ck['model'],strict=True)
    model.eval()
    assert sum(t.numel() for t in model.parameters())==report['neuralParams']
    assert set(data).isdisjoint(meta['stress']) and len(meta['stress'])==10
    for method,p in preds['oof'].items():
        assert metrics(p,data)==report['oof'][method]
    rows=[]; changes=Counter(); locked=0; checks=0; mismatches=0
    for key,part in data.items():
        n=len(part['x'])
        folds=[-1]*n
        for name,l,r,f in report['plan']:
            if name!=key:continue
            assert 0<=l<r<=n and all(x==-1 for x in folds[l:r])
            folds[l:r]=[f]*(r-l)
        assert set(folds)==set(range(5))
        pred=predict(model,chart(part['x']),part['y'])
        for i,(event,truth) in enumerate(zip(part['x'],part['y'],strict=True)):
            infill=preds['infill'][key][i][:3]
            if not truth:
                checks+=1
                mismatches+=int(pred[i][:3]!=infill)
                continue
            assert truth==infill==pred[i][:3]
            locked+=1
            a=preds['oof']['neural'][key][i][:3]
            b=preds['oof']['linear'][key][i][:3]
            mistakes=[k for k,y,z in zip(['hand','technique','fingers'],truth,a) if y!=z]
            if truth[1]!=a[1]:changes[truth[1]+' -> '+a[1]]+=1
            rows.append([key,event[0],event[1],event[2],event[6],folds[i],*truth,*a,*b,'+'.join(mistakes)])
    with (root/'review.csv').open('w',encoding='utf-8-sig',newline='') as f:
        wr=csv.writer(f)
        wr.writerow(['chart','noteId','measureIndex','ms','kind','fold','goldHand','goldOp','goldDigits',
                     'neuralHand','neuralOp','neuralDigits','linearHand','linearOp','linearDigits','mismatch'])
        wr.writerows(rows)
    audit=dict(locked=locked,unchecked=checks,cpuVsGpuDiscreteDifferences=mismatches,confusions=changes)
    (root/'audit.json').write_text(json.dumps(audit,indent=2))
    print(audit)

if __name__=='__main__':
    arg=argparse.ArgumentParser()
    arg.add_argument('--root',type=Path,default=Path('output/v4_r1'))
    verify(arg.parse_args().root)
