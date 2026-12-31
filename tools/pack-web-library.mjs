// Produce small, immutable *public* chart inputs for DeepChuni's web build.
// No user projects, media, file paths, or recognition scores are exported.
// Only discrete KEEP / hand + technique + digits decisions are needed.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {catalog,loadCatalog} from './labeler-server.mjs';
import {openOfflineCharts} from './offline-charts.mjs';
import {openHybridLibrary} from './labeler-hybrid.mjs';
import {parseChart} from '../labeler/core/prefill.mjs';

const root='output/',web=root+'web-library/';
const offline=openOfflineCharts(fs.existsSync(root+'v4_charts/index.json')?root+'v4_charts':root+'v4-release-build/v4_charts');
const library=openHybridLibrary(root+'v4_library');
assert(offline&&library);
fs.mkdirSync(web,{recursive:true});
const catalogRows=[],byKey=new Map();
for(const t of [...catalog.tracks,...offline.tracks]){
  const {id,d,title,lv,total}=t,key=id+'-'+d;
  assert(!byKey.has(key));
  byKey.set(key,t);
  catalogRows.push({id,d,title,lv,total,chartKey:key,artist:t.artist??'',base:t.base??null,
    catalogSource:'studio',hybrid:library.available(key,new Set())});
}
const packSize=100,three=x=>Math.round(x*1000)/1000;
for(let i=0;i<catalogRows.length;i+=packSize){
  const part=[];
  for(const item of catalogRows.slice(i,i+packSize)){
    const {id,d,chartKey,title}=item;
    const input=offline.input(id,d)??(await loadCatalog(chartKey)).input;
    const parsed=await parseChart(input.chartText);
    assert.equal(parsed.geometrySha256,input.geometrySha256);
    const {pc,notes,geometrySha256,chartTextSha256,durationMs}=parsed;
    item.geometrySha256=geometrySha256;
    const measureStartsMs=pc.measures.map(m=>three(m.startMs));
    measureStartsMs.push(three(Math.max(durationMs,pc.measures.at(-1).endMs)));
    const packed={chartKey,title,geometrySha256,chartTextSha256,measureStartsMs,
      notes:notes.map(n=>[n.noteId,n.measureIndex+1,three(n.ms),n.kind,three(n.endMs)]),
      chartText:input.chartText};
    if(input.predictions)packed.predictions=input.predictions.full;
    const proposal=library.attach(input,new Set()).hybridPrefill;
    assert.equal(!!proposal,item.hybrid);
    if(proposal){
      const dict=[null],lookup=new Map();
      packed.decisions=proposal.rows.map(([hand,op,digits,keep])=>{
        if(keep>=.5)return 0;
        const k=hand+op+digits;
        if(!lookup.has(k)){lookup.set(k,dict.length);dict.push([hand,op,digits])}
        return lookup.get(k);
      });
      packed.templates=dict;
    }
    part.push(packed);
  }
  fs.writeFileSync(path.join(web,'group-'+String(i/packSize).padStart(3,'0')+'.gz'),gzipSync(JSON.stringify(part),{level:6}));
  if(i%500===0)console.log('Prepared',i+part.length);
}
fs.writeFileSync(web+'catalog.json',JSON.stringify({tracks:catalogRows,weights:library.weights,model:library.model,solverVersion:catalog.version}));
console.log(byKey.size,'charts',library.ready,'prefills');
