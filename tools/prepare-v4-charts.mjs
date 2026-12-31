// Collect authorized EXP / MAS / ULT text only from a local Studio.
// Stage outside the live server's data directory. The release packer performs
// a second, independent audit before any chart enters a distribution archive.
import fs from 'node:fs';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {openOfflineCharts} from './offline-charts.mjs';
import {parseChart} from '../labeler/core/prefill.mjs';

const sha=data=>createHash('sha256').update(data).digest('hex');
const stage='output/v4-release-build/v4_charts';
const read=p=>JSON.parse(fs.readFileSync('output/'+p,'utf8'));
const library=read('v4_library/index.json'),origin=read('v4_r1_hybrid/manifest.json');
const get=async route=>{
  const r=await fetch('http://127.0.0.1:4401/api/'+route,{redirect:'error',signal:AbortSignal.timeout(20000)});
  assert.equal(r.status,200,route);
  return r.json();
};
const catalog=await get('catalog');
assert.equal(catalog.tracks.length,3642);
const sources=catalog.tracks.filter(t=>t.catalogSource==='studio').sort((a,b)=>a.id-b.id||a.d-b.d);
assert.equal(sources.length,3625);
const rows=[],chunks=[];
let offset=0;
for(const t of sources){
  const {id,d,chartKey,title,lv,base,total,artist}=t;
  assert([2,3,4].includes(d)&&Number.isSafeInteger(id)&&id+'-'+d===chartKey);
  const ref=library.entries[chartKey]??origin.protectedFiles[chartKey+'.label.json'];
  assert.equal(ref.chartKey,chartKey);
  const {chartText}=await get('chart/studio/'+id+'/'+d);
  assert.equal(sha(chartText),ref.chartTextSha256,chartKey);
  const {geometrySha256,notes}=await parseChart(chartText);
  assert.equal(geometrySha256,ref.geometrySha256,chartKey);
  if(ref.count)assert.equal(notes.length,ref.count,chartKey);
  const bytes=gzipSync(chartText,{level:6});
  rows.push({id,d,title,lv,base,total,artist,chartTextSha256:sha(chartText),
    geometrySha256,offset,length:bytes.length});
  chunks.push(bytes);offset+=bytes.length;
  if(rows.length%500===0)console.log('Checked',rows.length,'/',sources.length);
}
fs.mkdirSync(stage,{recursive:true});
fs.writeFileSync(stage+'/charts.bin',Buffer.concat(chunks));
fs.writeFileSync(stage+'/index.json',JSON.stringify({version:'chart-text-v1',rows}));
const offline=openOfflineCharts(stage);
for(const {id,d} of sources)assert(offline.input(id,d));
console.log('Validated',rows.length,'charts in',offset,'bytes');
