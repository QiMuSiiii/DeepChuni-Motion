"""Pack authorized chart text and two frozen prediction streams, never media.
Python 3.11+. Does no inference, downloads or judgment.
"""
from pathlib import Path
import argparse,base64,gzip,hashlib,json,os,re,struct
from collections import Counter

def check(x,message):
    if not x: raise ValueError(message)
def sha(b):return hashlib.sha256(b).hexdigest()
def load(path):return json.loads(path.read_text('utf-8-sig'))
def js(data):
    return json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(',',':')).replace('<','\\u003c')
def write(path,s):
    path.parent.mkdir(parents=True,exist_ok=True)
    tmp=path.with_suffix('.tmp')
    tmp.write_text(s,encoding='utf-8',newline='\n')
    os.replace(tmp,path)
def source(body,d):
    chunks=re.split(r'(?m)^&([a-zA-Z0-9_]+)=',body.replace('\r\n','\n').replace('\r','\n'))
    fields=dict(zip(chunks[1::2],chunks[2::2]))
    part=fields.get('chart_'+str(d),'').strip().removeprefix('\ufeff')
    part=re.sub(r'^lxchu/1[ \t]*\n','',part)
    check(part and not re.search(r'(?i)(?:^&|https?://|data:|file:|[A-Za-z]:\\|^#\s*(?:music|wav))',part,re.M),'unexpected chart field')
    return part.encode('utf-8')
def header(path,mode,n,tag):
    with path.open('rb') as f: info=json.loads(f.read(512))
    check(info['shape']==[n,9] and path.stat().st_size==512+30*n,'invalid shape')
    check(info['tag']==tag and info['mode']==mode and info['lookaheadMs']==(650 if mode=='lookahead' else None),'mode mismatch')
    check(re.fullmatch('[a-f0-9]{64}',info['model']),'checkpoint')
    return info
def slice_stream(f,pos,n,total):
    f.seek(512+28*pos)
    a=f.read(28*n)
    f.seek(512+28*total+2*pos)
    b=f.read(2*n)
    check(len(a)+len(b)==30*n,'short data')
    return a+b
def run(options):
    root=options.root.resolve()
    data=root/'data'
    manifest=load(options.manifest)
    n=manifest['count']
    tag=options.tag
    check(re.fullmatch('v3_h[0-9]+',tag),'release')
    items={(int(c['id']),int(c['d'])):c for c in load(options.catalogue) if c['d'] in [2,3,4]}
    keys=set(options.keys or ())
    check(len(items)==len(manifest['rows'])==3641,'catalogue size')
    a=header(options.full,'full',n,tag);b=header(options.lookahead,'lookahead',n,tag)
    check(a['geom']==b['geom'] and a['model']!=b['model'],'plan binding')
    build={'version':tag,'schema':1,'full':a['model'],'lookahead':b['model'],'tracks':[]}
    pos=0
    with options.full.open('rb') as ff,options.lookahead.open('rb') as ll:
        for m in manifest['rows']:
            check(pos==m['offset'] and m['count']>0,'row order')
            offset=pos;count=m['count'];pos+=count
            key=m['key']
            if keys and key not in keys:continue
            i,d=map(int,key.split(':'));c=items[(i,d)]
            check(c['total']==m['total'] and d in (2,3,4),'scope')
            raw=(options.charts/f'{i}.txt').read_bytes()
            check(sha(raw)==m['sha256'],'source drift '+key)
            text=source(raw.decode('utf-8-sig'),d)
            record=struct.pack('<4sIIII',b'DCM1',i,d,count,len(text))+text+slice_stream(ff,offset,count,n)+slice_stream(ll,offset,count,n)
            bin64=base64.b64encode(gzip.compress(record,compresslevel=3,mtime=0)).decode('ascii')
            line='window.acceptMotionData('+js(key)+',"'+bin64+'");\n'
            write(data/f'{i}-{d}.js',line)
            build['tracks'].append({'id':i,'d':d,'lv':str(c['lv']),'title':c['title'],'total':c['total'],'n':count,
                'file':sha(line.encode()),'sha':sha(record),'geometry':m['geometry']})
    size=len(build['tracks'])
    check(pos==n and size==(len(keys) or 3641),'coverage')
    write(data/'catalog.js','window.DeepChuniData='+js(build)+';\n')
    print(tag,size,Counter(t['d'] for t in build['tracks']))
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--tag',required=True)
    for field in ['catalogue','manifest','charts','full','lookahead','root']:
        p.add_argument('--'+field,type=Path,required=True)
    p.add_argument('--keys',nargs='*')
    run(p.parse_args())
