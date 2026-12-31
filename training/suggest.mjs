// Experimental offline review. No document is emitted or written back to 4401.
import {spawnSync} from 'node:child_process';
import {loadCatalog,catalog} from '../tools/labeler-server.mjs';
import {parseChart,prefill} from '../labeler/core/prefill.mjs';
import {dir,inventory,assertUnlabeled,read,triple} from './hybrid-data.mjs';
import {geometry} from './prepare.mjs';
import {propose,replay} from './hybrid-decode.mjs';

const key=process.argv[2];
if(!/^\d{1,6}-[234]$/.test(key))throw Error('Usage: node training/suggest.mjs 171-3');
const {protectedFiles,stress}=read(dir+'manifest.json');
if(stress.includes(key))throw Error('Reserved holdout');
const [id,d]=key.split('-').map(Number);
const check=chart=>assertUnlabeled(chart,inventory(),protectedFiles);
const base='http://127.0.0.1:4401/api/chart/studio/';
async function getStudio(){
  const response=await fetch(base+id+'/'+d,{redirect:'error'});
  if(!response.ok)throw Error('Studio unavailable, HTTP '+response.status);
  return response.json();
}
const input=catalog.tracks.some(t=>t.id===id&&t.d===d)?(await loadCatalog(key)).input:await getStudio();
if(input.id!==id||input.d!==d||input.chartKey!==key)throw Error('Chart identification mismatch');
const parsed=await parseChart(input.chartText);
const chart={chartKey:key,songId:id,diff:d,geometrySha256:parsed.geometrySha256,chartTextSha256:parsed.chartTextSha256};
check(chart);
const out=spawnSync('python',['-B','training/hybrid-check.py','--geometry-stdin'],
  {input:JSON.stringify(geometry(parsed)),encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
if(out.status!==0)throw Error(out.stderr||'CPU inference failed');
const rows=JSON.parse(out.stdout);
const ctx=await prefill(input,'full');
check(ctx.doc.chart);
const {doc}=propose(ctx.doc,parsed,rows);
const result=replay(ctx,doc,true);
const proposed=doc.notes.flatMap((n,i)=>n.source==='model_prefill'?[{noteId:n.noteId,timeMs:n.ms,
  original:triple(ctx.doc.notes[i]),proposed:triple(n),keepProbability:rows[i][3]}]:[]);
check(ctx.doc.chart);
console.log(JSON.stringify({reviewOnly:true,chart:key,usedByEditor:false,
  errors:result.errors,overSpeed:result.overSpeed,rigErrs:result.rigErrs,
  attack:result.ATTACK,miss:result.MISS,proposed}));
