// Optional chart-only supplement for the 17 built-in DCM1 examples.
// Never load scripts, media, external addresses or user projects from this store.
import fs from 'node:fs';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const validHash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const check=ok=>{if(!ok)throw Error('离线谱面包内容不完整或校验失败')};

export function openOfflineCharts(folder){
  const index=path.join(folder,'index.json');
  if(!fs.existsSync(index))return null;
  const packed=path.join(folder,'charts.bin');
  check(fs.lstatSync(packed).isFile()&&fs.lstatSync(index).isFile());
  const size=fs.statSync(packed).size;
  const {version,rows}=JSON.parse(fs.readFileSync(index,'utf8'));
  check(version==='chart-text-v1'&&Array.isArray(rows)&&rows.length>0);
  const byKey=new Map(),tracks=[];
  let pos=0;
  for(const row of rows){
    const {id,d,title,lv,artist,base,total,chartTextSha256,geometrySha256,offset,length}=row;
    check(Number.isSafeInteger(id)&&id>=0&&id<1000000&&[2,3,4].includes(d));
    check([title,artist,lv].every(v=>typeof v==='string')&&title&&Number.isSafeInteger(total)&&
      total>=0&&(base==null||Number.isFinite(base))&&validHash(chartTextSha256)&&validHash(geometrySha256));
    check(offset===pos&&Number.isInteger(length)&&length>0&&length<=4194304);
    pos+=length;
    const chartKey=id+'-'+d;
    check(!byKey.has(chartKey));
    const t={id,d,chartKey,title,artist,base,lv,total,catalogSource:'studio'};
    tracks.push(t);byKey.set(chartKey,{t,row});
  }
  check(pos===size);
  function input(id,d){
    const item=byKey.get(id+'-'+d);
    if(!item)return null;
    const {t,row:{length,offset,geometrySha256,chartTextSha256}}=item;
    const buf=Buffer.alloc(length),fd=fs.openSync(packed,'r');
    try{check(fs.readSync(fd,buf,0,length,offset)===length)}
    finally{fs.closeSync(fd)}
    const text=gunzipSync(buf,{maxOutputLength:4194304});
    check(digest(text)===chartTextSha256);
    const chartText=new TextDecoder('utf-8',{fatal:true}).decode(text);
    check(chartText&&!/(?:^&|https?:\/\/|data:|file:|[a-z]:\\|^#\s*(?:music|wav))/im.test(chartText));
    return {...t,songId:t.id,diff:t.d,sourceKind:'studio',chartText,geometrySha256,chartTextSha256};
  }
  return {tracks,input};
}
