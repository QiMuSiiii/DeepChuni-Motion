// Only explicit whole-chart approval licenses the "kept" interpretation.
// Never infer approval for another chart merely because it has an on-disk save.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import {trainKeys,geometry,stress,dir as retired} from './prepare.mjs';
import {verify,loadCatalog} from '../tools/labeler-server.mjs';
import {playbackDocument} from '../labeler/ui/site.mjs';
import {airborne,verified,exportJSONL,importJSONL,validateLabelDocument} from '../labeler/core/schema.mjs';
import {prefill,loadLabelDocument} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {readSensors} from '../labeler/core/arcade-sensors.mjs';
import {dt} from '../air-physics/air-sensor-refined.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';

export const dir='output/v4_r1_hybrid/';
export const sha=b=>createHash('sha256').update(b).digest('hex');
export const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
export const source=k=>'output/labels/'+k+'.label.json';
export const triple=n=>[n.hand,n.subPrimitive,n.fingers.map(x=>x[1]).join('')];
export function approvedAt(key){
  if(!trainKeys.includes(key))return null;
  const raw=fs.readFileSync(retired+'sources.json');
  // This approval applies to a single set of versions, even if the old
  // preparation command gets run again after another editing session.
  assert.equal(sha(raw),'6f7abe35e15219caf396dcc570f83d24758d7d5e2a7a077b942ef330073c6024',
    'The approved snapshot has changed');
  return JSON.parse(raw).sources[key].raw;
}
export function labelState(n){
  if(n.ambiguous)return 'skip';
  // Review status is independent of the decision to reuse a solver stroke.
  if(n.source==='solver_prefill')return 'keep';
  return verified(n)?'edit':'skip';
}
export function inventory(){
  return Object.fromEntries(fs.readdirSync('output/labels').filter(p=>p.endsWith('.label.json')).map(p=>{
    const bytes=fs.readFileSync('output/labels/'+p);
    const {chart:{songId,diff,chartKey,geometrySha256,chartTextSha256}}=JSON.parse(bytes);
    return [p,{songId,diff,chartKey,geometrySha256,chartTextSha256,sha256:sha(bytes)}];
  }));
}
export function protectedChart(chart,registry){
  return Object.values(registry).some(v=>(v.chartKey&&v.chartKey===chart.chartKey)||
    (chart.songId!=null&&v.songId!=null&&Number(v.songId)===Number(chart.songId)&&Number(v.diff)===Number(chart.diff))||
    (v.geometrySha256&&v.geometrySha256===chart.geometrySha256)||
    (chart.chartTextSha256&&v.chartTextSha256===chart.chartTextSha256&&Number(v.diff)===Number(chart.diff)));
}
export function assertUnlabeled(chart,live,atTraining){
  if(!chart?.chartKey||!chart.geometrySha256||!chart.chartTextSha256)throw Error('Missing chart identity');
  if(protectedChart(chart,live)||protectedChart(chart,atTraining))
    throw Error('Chart already labeled or protected. Refusing prediction: '+chart.chartKey);
}
export async function teacher(key){
  const bytes=fs.readFileSync(source(key));
  assert.equal(sha(bytes),approvedAt(key),'Approval does not cover this file revision');
  const raw=JSON.parse(bytes),{input}=await verify(raw,key);
  const ctx=await prefill({...raw.chart,...input},'full');
  const base=structuredClone(ctx.doc);
  loadLabelDocument(ctx,raw);
  const synth=createPoseSynth(ctx.pc,ctx.activeNotes,ctx.timeline,playbackDocument(ctx.doc),'hybrid');
  return {ctx,base,synth};
}
// The full motion reference stays offline, separate from the three
// classification targets. It must never be fed to a model or prefill.
export function motionReference(doc,base,parsed,timeline){
  assert(doc.notes.every(verified),'Motion reference requires complete review');
  assert.equal(doc.chart.chartKey,base.chart.chartKey);
  validateLabelDocument(doc,parsed);
  const jsonl=exportJSONL(doc,timeline);
  const restored=importJSONL(jsonl,base);
  assert(restored.notes.every(verified));
  return {jsonl,playback:playbackDocument(restored)};
}
function capture(synth){
  const frames=[];
  for(let f=0;f<synth.count;f++){
    const pose=synth.evalPoseAt(f*dt),sense=readSensors(pose);
    // L/R wrist location, palm height, deck and IR, plus ten contact bits.
    frames.push(['L','R'].flatMap(h=>[+sense[h].x.toFixed(4),+sense[h].z.toFixed(4),
      sense[h].padMask,sense[h].irMask,pose[h].fingers.reduce((a,d,i)=>a|(+d.pressed<<i),0)]));
  }
  return frames;
}
export async function prepare(){
  const before=inventory(),sets={train:{},stress:{}},manifest={sources:{},protectedFiles:before,stress};
  fs.mkdirSync(dir,{recursive:true});
  if(fs.existsSync(dir+'hybrid.pt'))throw Error('Experiment directory already contains a fitted checkpoint.');
  for(const key of trainKeys){
    const {ctx,base,synth}=await teacher(key),{doc,parsed}=ctx;
    const normalized=read(retired+'gold/'+key+'.gold.json');
    const frames=capture(synth),states=doc.notes.map(labelState);
    // teacher() checked the immutable whole-chart approval. Preserve
    // accepted KEEP gestures on a copy without changing the source.
    if(!states.includes('skip')){
      const approved={...doc,notes:doc.notes.map(n=>({...n,verified:true}))};
      const {playback,jsonl}=motionReference(approved,base,ctx.parsed,synth);
      const restored=createPoseSynth(ctx.pc,ctx.activeNotes,ctx.timeline,playback,'hybrid');
      assert.deepEqual(capture(restored),frames,'Motion changed on round trip: '+key);
      fs.writeFileSync(dir+key+'.motion.jsonl',jsonl);
    }
    const y=doc.notes.map((n,i)=>{
      const g=normalized.notes[i];assert.equal(n.noteId,g.noteId);
      if(states[i]==='skip')return null;
      // Air kind comes from the chart. Never change a ground stroke, owner or digit.
      if(!airborne(n)&&states[i]==='edit')assert.deepEqual(triple(n),triple(g));
      const op=airborne(n)?(['air','airaction'].includes(n.kind)?'air_wave':'air_hold'):n.subPrimitive;
      return [n.hand,op,triple(n)[2],states[i]==='keep'?1:0];
    });
    const {final}=createJudgment(ctx.pc,synth,doc);
    const errors=diagnose(ctx.pc,ctx.activeNotes,doc,synth).filter(e=>e.severity==='error').length;
    assert.equal(final.counts[2]+final.counts[3]+errors,0);
    // Physical supervision at every 120 Hz sample inside each loss window.
    // Store the raw frames independently from geometry used at inference.
    const x=geometry(parsed);
    const part=sets.train[key]={x,y,frames};
    const rec={hash:approvedAt(key),geometry:doc.chart.geometrySha256,
       score:final.score,counts:final.counts,frames:frames.length,errors,
       approved:y.filter(Boolean).length,manual:states.filter(x=>x==='edit').length,
       keep:states.filter(x=>x==='keep').length,excluded:doc.notes.filter((_,i)=>!y[i]).map(n=>n.noteId)};
    manifest.sources[key]=rec;
    console.log(key,rec.score,rec.counts,rec.frames,rec.manual,rec.keep,rec.excluded);
    fs.writeFileSync(dir+key+'.teacher.json',JSON.stringify({states,y,base:base.notes.map(triple),hash:sha(JSON.stringify(part))}));
  }
  for(const key of stress){
    const {parsed,input}=await loadCatalog(key);
    assert(!protectedChart({chartKey:key,songId:input.id,diff:input.d,geometrySha256:parsed.geometrySha256},before));
    sets.stress[key]={x:geometry(parsed)};
  }
  assert.equal(Object.values(manifest.sources).reduce((s,x)=>s+x.approved,0),3370);
  // Reuse the original immutable split for a paired evaluation, no old weights.
  sets.plan=read(retired+'training.json').plan;
  const blob=JSON.stringify(sets);
  manifest.sha256=sha(blob);
  fs.writeFileSync(dir+'hybrid.json',blob);
  fs.writeFileSync(dir+'manifest.json',JSON.stringify(manifest,null,2));
  assert.deepEqual(inventory(),before);
}
if(path.resolve(process.argv[1]??'')===fileURLToPath(import.meta.url))await prepare();
