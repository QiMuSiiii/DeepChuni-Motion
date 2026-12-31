// Store prefill decisions separately from all user saves. No model training here.
import fs from 'node:fs';
import path from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import assert from 'node:assert/strict';
import {dir,inventory,read,protectedChart,sha} from './hybrid-data.mjs';
import {geometry} from './prepare.mjs';
import {parseChart} from '../labeler/core/prefill.mjs';
import {loadCatalog} from '../tools/labeler-server.mjs';

const started=Date.now(),root='output/v4_library/',model='v4_r1_hybrid';
const weights=read(dir+'metrics.json').weights;
assert.equal(sha(fs.readFileSync(dir+'hybrid.pt')),weights);
const disk=root+weights+'/';
const endpoint='http://127.0.0.1:4401/api/';
async function get(route){
  const res=await fetch(endpoint+route,{redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!res.ok)throw Error('HTTP '+res.status+' '+(await res.text()).slice(0,130));
  return res.json();
}
const health=await get('health');
assert.equal(path.resolve(health.outDir),path.resolve('output/labels'));
const {tracks,studioCatalog}=await get('catalog');
assert(studioCatalog.available&&tracks.length===studioCatalog.totalTracks);
assert.equal(new Set(tracks.map(t=>t.chartKey)).size,tracks.length);
const before=inventory(),previous=read(dir+'manifest.json').protectedFiles;
const registry={...before};
for(const [name,meta] of Object.entries(previous))registry['snapshot-'+name]=meta;
fs.mkdirSync(disk,{recursive:true});
const entries={},excluded=[],errors={},queue=[];
for(const t of tracks){
  assert(/^\d{1,6}-[234]$/.test(t.chartKey)&&t.chartKey===t.id+'-'+t.d);
  if(t.savedChartKey||protectedChart({chartKey:t.chartKey,songId:t.id,diff:t.d},registry))excluded.push(t.chartKey);
  else queue.push(t);
}
const progress=()=>{
  const values=Object.values(entries);
  const stat={total:tracks.length,skipped:excluded.length,ready:values.length,notes:values.reduce((s,v)=>s+v.count,0),
    changed:values.reduce((s,v)=>s+v.edits,0),errors:Object.keys(errors).length,seconds:Math.round((Date.now()-started)/1000)};
  fs.writeFileSync(root+'progress.json',JSON.stringify({...stat,excluded,failures:errors}));
  console.log(JSON.stringify(stat));return stat;
};
function atomic(file,b){
  const tmp=file+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,b);fs.renameSync(tmp,file);
}
const slots=Number(process.argv[2]??2);
assert(Number.isInteger(slots)&&slots>=1&&slots<=6);
let index=0;
async function worker(){
  const child=spawn('python',['-B','-u','training/library-worker.py'],{stdio:['pipe','pipe','inherit'],windowsHide:true});
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const take=async()=>{const r=await lines.next();if(r.done)throw Error('Worker closed');return JSON.parse(r.value)};
  try{
    assert.equal((await take()).ready,weights);
    while(index<queue.length){
      const t=queue[index++],key=t.chartKey,file=disk+key+'.json.gz';
      try{
        const {parsed}=t.catalogSource==='builtin'?await loadCatalog(key):
          {parsed:await parseChart((await get('chart/studio/'+t.id+'/'+t.d)).chartText)};
        const chart={chartKey:key,songId:t.id,diff:t.d,geometrySha256:parsed.geometrySha256,chartTextSha256:parsed.chartTextSha256};
        if(protectedChart(chart,registry)||fs.existsSync('output/labels/'+key+'.label.json')){excluded.push(key);continue}
        let result;
        if(fs.existsSync(file)){
          const cached=JSON.parse(gunzipSync(fs.readFileSync(file)));
          if(cached.weights===weights&&cached.chartKey===key&&cached.geometrySha256===chart.geometrySha256&&
             cached.chartTextSha256===chart.chartTextSha256&&cached.rows.length===parsed.notes.length)result=cached;
        }
        if(!result){
          child.stdin.write(JSON.stringify(geometry(parsed))+'\n');
          const {rows,error}=await take();
          if(error)throw Error(error);
          assert.equal(rows.length,parsed.notes.length);
          result={...chart,model,weights,rows};
        }
        const bytes=gzipSync(JSON.stringify(result),{level:2});
        for(const [h,op,f,g,p] of result.rows)assert(['L','R','BOTH'].includes(h)&&op&&/^[1-5]+$/.test(f)&&
          Number.isFinite(g)&&g>=0&&g<=1&&Number.isFinite(p)&&p>=0&&p<=1);
        atomic(file,bytes);
        entries[key]={...chart,count:result.rows.length,edits:result.rows.filter(row=>row[3]<.5).length,hash:sha(bytes)};
        const done=Object.keys(entries).length;
        if(done%100===0||done===5)progress();
      }catch(e){errors[key]=e.message;console.error(key,e.message);progress()}
    }
  }finally{child.stdin.end()}
}
progress();
await Promise.all(Array.from({length:slots},worker));
const after=inventory();
for(const [name,doc] of Object.entries(before))assert.equal(doc.sha256,after[name]?.sha256,name+' changed during inference');
for(const [key,entry] of Object.entries(entries)){
  if(protectedChart(entry,after)){delete entries[key];excluded.push(key);continue}
  const bytes=fs.readFileSync(disk+key+'.json.gz');
  assert.equal(sha(bytes),entry.hash);
  assert.equal(JSON.parse(gunzipSync(bytes)).rows.length,entry.count);
}
const stat=progress();
assert.equal(stat.errors,0,'Fix errors and rerun to resume');
assert.equal(stat.ready+stat.skipped,tracks.length);
atomic(root+'index.json',JSON.stringify({model,weights,...stat,excluded,entries}));
console.log('Verified and indexed',stat.ready);
