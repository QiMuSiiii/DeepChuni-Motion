import fs from 'node:fs';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {HYBRID} from '../labeler/core/hybrid.mjs';

// A complete, atomically published index. Never expose the filesystem or
// mutate the shared catalog input. No predictions are written to labels/.
export function openHybridLibrary(folder){
  const indexFile=path.join(folder,'index.json');
  if(!fs.existsSync(indexFile))return null;
  const index=JSON.parse(fs.readFileSync(indexFile,'utf8'));
  const {weights,entries,model,ready,excluded,total}=index;
  if(model!==HYBRID||!/^[0-9a-f]{64}$/.test(weights)||Object.keys(entries).length!==ready||
    index.errors!==0||excluded.length+ready!==total)throw Error('Incomplete hybrid index');
  const skip=new Set(excluded);
  function available(key,protectedSet){
    if(skip.has(key)||!Object.hasOwn(entries,key))return false;
    const entry=entries[key];
    return !protectedSet.has(key)&&!protectedSet.has(entry.geometrySha256)&&
      !protectedSet.has(entry.chartTextSha256+':'+entry.diff);
  }
  function attach(input,protectedSet){
    const key=input.chartKey;
    if(!/^\d{1,6}-[234]$/.test(key)||!available(key,protectedSet))return input;
    const e=entries[key];
    if(e.geometrySha256!==input.geometrySha256||e.chartTextSha256!==input.chartTextSha256||
       input.id!==e.songId||input.d!==e.diff)return input;
    const data=fs.readFileSync(path.join(folder,weights,key+'.json.gz'));
    if(createHash('sha256').update(data).digest('hex')!==e.hash)throw Error('Hybrid prefill checksum mismatch');
    const packet=JSON.parse(gunzipSync(data,{maxOutputLength:16*1024*1024}));
    if(packet.chartKey!==key||packet.weights!==weights||packet.model!==model||packet.rows.length!==e.count||
       packet.geometrySha256!==e.geometrySha256||packet.chartTextSha256!==e.chartTextSha256)
      throw Error('Hybrid prefill identity mismatch');
    return {...input,solverVersion:input.modelVersion??'neutral-raw',modelVersion:model,hybridPrefill:packet};
  }
  return {available,attach,model,weights,ready};
}

export function protectSaved(set,c){
  set.add(c.chartKey);
  if(c.songId!=null)set.add(c.songId+'-'+c.diff);
  set.add(c.geometrySha256);
  set.add(c.chartTextSha256+':'+c.diff);
}
