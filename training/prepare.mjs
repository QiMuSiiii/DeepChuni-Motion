// Run from the repository root after export-clean-gold. Never place prefill
// values or the body of a chart file into the neural input.
import {readFileSync as read,writeFileSync as write} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {verify,loadCatalog} from '../tools/labeler-server.mjs';
import {verified,airborne} from '../labeler/core/schema.mjs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

export const trainKeys=['3-2','710-3','317-3'];
export const stress=JSON.parse(read(new URL('stress10.json',import.meta.url)));
export const dir='output/v4_r1/';
const digest=data=>createHash('sha256').update(data).digest('hex');
export function geometry(parsed){
  const mines=parsed.pc.notes.filter(n=>n.kind==='mine'||n.kind==='damage');
  return parsed.notes.map((n,i)=>{
    const route=parsed.activeNotes[i].nodes??[];
    const near=mines.filter(q=>Math.abs(q.ms-n.ms)<=200);
    const dist=Math.min(16,...near.map(q=>Math.max(0,n.l-q.r-1,q.l-n.r-1)));
    return [n.noteId,n.measureIndex,+n.ms.toFixed(3),+n.endMs.toFixed(3),n.l,n.r,n.kind,+n.isEx,
      n.airDir,n.parentId,route.at(-1)?.l??n.l,route.at(-1)?.r??n.r,route.length,dist,
      route.map(q=>[+q.ms.toFixed(3),q.l,q.r])];
  });
}
export function extract(parsed,doc){
  const x=geometry(parsed);
  if(!doc)return {x};
  assert.equal(x.length,doc.notes.length);
  const y=doc.notes.map(n=>{
    assert.equal(n.weight,+verified(n));
    if(n.weight!==1)return null;
    // Ordered anatomical digits have the same indices on a mirror.
    return [n.hand,n.subPrimitive,n.fingers.map(f=>f[1]).join('')];
  });
  return {x,y};
}
export async function prepare(){
  const dataset={train:{},stress:{}},sources={};
  assert.equal(new Set([...trainKeys,...stress]).size,13);
  for(const key of trainKeys){
    const bytes=read('output/labels/'+key+'.label.json'),raw=JSON.parse(bytes);
    const gold=JSON.parse(read(dir+'gold/'+key+'.gold.json'));
    const {parsed}=await verify(gold,key);
    for(const [i,n] of gold.notes.entries()){
      const old=raw.notes[i];
      assert.equal(old.noteId,n.noteId);
      assert.equal(+verified(old),n.weight);
      if(!n.weight)continue;
      for(const k of ['fingers','hand','slideRelays','airAction','gestureGroupId','row','crossIntent'])
        assert.deepEqual(n[k],old[k],key+' #'+n.noteId+' '+k);
      if(!airborne(n))assert.deepEqual([n.primitive,n.subPrimitive],[old.primitive,old.subPrimitive]);
    }
    const part=extract(parsed,gold);
    const check=structuredClone(gold);
    for(const n of check.notes){
      delete n.solverBaseline;
      if(!n.weight)Object.assign(n,{hand:'BOTH',fingers:['L5','R5'],subPrimitive:'palm'});
    }
    assert.deepEqual(extract(parsed,check),part);
    dataset.train[key]=part;
    sources[key]={raw:digest(bytes),geometry:parsed.geometrySha256,reviewed:part.y.filter(Boolean).length,
      masked:part.y.filter(t=>!t).length,repairs:gold.goldRepairs.length};
  }
  for(const key of stress){
    const {parsed}=await loadCatalog(key);
    dataset.stress[key]=extract(parsed);
  }
  const data=JSON.stringify(dataset);
  const manifest={sources,stress,sha256:digest(data)};
  write(dir+'input.json',data);
  write(dir+'sources.json',JSON.stringify(manifest,null,2));
  console.log(manifest);
}
if(path.resolve(process.argv[1]??'')===fileURLToPath(import.meta.url))await prepare();
