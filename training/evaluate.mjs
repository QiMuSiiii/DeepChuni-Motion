import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {verify,loadCatalog} from '../tools/labeler-server.mjs';
import {airDefaults,prefill,solve,loadLabelDocument} from '../labeler/core/prefill.mjs';
import {airborne,gestures,primitives,groundLong,verified,validateLabelDocument,sides,splitRelay} from '../labeler/core/schema.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {spanAt} from '../runtime/v2/group-planner.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {ceiling} from '../labeler/scripts/export-clean-gold.mjs';
import {dir,trainKeys,stress,geometry} from './prepare.mjs';
const sha=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const json=f=>JSON.parse(fs.readFileSync(dir+f));
const save=(f,v)=>fs.writeFileSync(dir+f,JSON.stringify(v,null,2));
const operations=['join','press','sweep','palm','beat','flick','palm_flick'];
const keyOf=n=>[n.hand,n.subPrimitive,n.fingers.map(d=>d[1]).join('')];
function measure(rows){
  const result={n:rows.length,hands:0,technique:0,fingers:0,edits:0,classes:{}};
  for(const [a,b] of rows){
    const same=a[0]===b[0],sub=a[1]===b[1],exact=same&&a[2]===b[2];
    result.hands+=+same;result.technique+=+sub;result.fingers+=+exact;result.edits+=+!(exact&&sub);
  }
  for(const op of operations){
    let tp=0,p=0,n=0;
    for(const [a,b] of rows){
      p+=+(a[1]===op);n+=+(b[1]===op);tp+=+(a[1]===op&&b[1]===op);
    }
    result.classes[op]=[tp,p,n,2*tp/Math.max(1,n+p)];
  }
  result.macro=Object.values(result.classes).reduce((s,a)=>s+a[3],0)/operations.length;
  return result;
}
function gap(a,b){return Math.max(0,a[0]-b[1],b[0]-a[1])}
// No hand, gesture or finger replacements after prediction. Only expand
// per-note decisions into strokes and conditional handoffs of held notes.
function assemble(doc,rows,parsed,locked=false){
  const copy=structuredClone(doc);assert.equal(copy.notes.length,rows.length);
  copy.wristAnchors={L:[],R:[]};delete copy.goldRepairs;
  const strokes={};let relays=0;
  for(const [i,n] of copy.notes.entries()){
    if(locked&&verified(n)){assert.deepEqual(rows[i].slice(0,3),keyOf(n));continue}
    const [hand,subPrimitive,digits]=rows[i];
    const primitive=primitives.find(p=>Object.hasOwn(gestures[p],subPrimitive));
    const fingers=sides(hand).flatMap(h=>[...digits].map(d=>h+d));
    Object.assign(n,{hand,primitive,subPrimitive,fingers,row:'auto',crossIntent:'auto',contactX:null,
      gestureGroupId:null,slideRelays:[],airAction:airborne(n)?airDefaults(n):null,source:'model_prefill',
      verified:false,ambiguous:false,comment:''});
    delete n.weight;delete n.primaryFinger;delete n.holdBodyPosture;
    if(airborne(n))continue;
    const p=strokes[hand];
    if(subPrimitive==='sweep'){
      n.gestureGroupId=p?.subPrimitive==='sweep'&&n.ms-p.ms<=85&&n.ms>p.ms?
        p.gestureGroupId:'r1-'+n.eventIndex;
    }
    strokes[hand]=n;
  }
  const notes=copy.notes;
  for(const n of notes){
    if(!groundLong(n)||n.kind!=='slide'||n.hand==='BOTH'||locked&&verified(n))continue;
    let owner=n.hand,last=n.ms;
    for(const q of notes){
      if(q.ms>=n.endMs-40)break;
      if(q.ms-last<90||q.hand!==owner||airborne(q))continue;
      const p=spanAt(parsed.activeNotes[n.eventIndex],q.ms);
      if(gap(p,[q.l,q.r+1])<=4.35)continue;
      const other=owner==='L'?'R':'L';
      if(notes.some(o=>o!==n&&sides(o.hand).includes(other)&&o.ms<=q.ms&&o.endMs>=q.ms&&
        (airborne(o)||gap(p,spanAt(parsed.activeNotes[o.eventIndex],q.ms))>4.35)))continue;
      if(splitRelay(n,q.ms)){owner=other;last=q.ms;relays++}
    }
  }
  validateLabelDocument(copy,parsed);
  return {doc:copy,relays};
}
function score(parsed,timeline,doc){
  const {issues,drops,stats,...r}=ceiling(parsed,timeline,doc);
  const errors=issues.filter(e=>e.severity==='error');
  const types={};for(const e of errors)types[e.code]=(types[e.code]??0)+1;
  return {...r,errors:errors.length,types,warnings:issues.filter(v=>v.severity==='warn').length,
    firstErrors:errors.slice(0,6),firstDrops:drops.filter(e=>e.judgment!=='JUSTICE').slice(0,8)};
}
function matchTechnique(m){
  return m.hands/m.n>=.9&&m.fingers/m.n>=.75&&m.edits/m.n<=.28&&
    m.classes.press[3]>=.72&&m.classes.palm[3]>=.8&&m.classes.sweep[3]>=.65;
}
const source=json('sources.json'),inputs=json('input.json');
assert.equal(sha(dir+'input.json'),source.sha256);
const p=json('predictions.json'),training=json('training.json');
assert.equal(training.weightSha256,sha(dir+'r1.pt'));assert.equal(training.sha256,source.sha256);
const report={checkpoint:training.weightSha256,comparison:{},full:{},stress:{},perChart:{}};
const samples={H20:[],rule:[],linear:[],neural:[]};
for(const key of trainKeys){
  const f='output/labels/'+key+'.label.json';
  assert.equal(sha(f),source.sources[key].raw);
  const raw=JSON.parse(fs.readFileSync(f)),gold=json('gold/'+key+'.gold.json');
  const {parsed,input}=await verify(gold,key);
  assert.deepEqual(geometry(parsed),inputs.train[key].x);
  const ctx=await prefill({...raw.chart,...input},'full');
  loadLabelDocument(ctx,raw);
  const replay=(mode)=>createJudgment(ctx.pc,createPoseSynth(ctx.pc,ctx.activeNotes,ctx.timeline,raw,mode),raw).final;
  const {timeline}=ctx;
  const rec=report.full[key]={userHybrid:replay('hybrid'),userPure:replay('annotations_only'),
    cleaned:score(parsed,timeline,gold)};
  const h=structuredClone(raw);
  for(const n of h.notes){
    delete n.primaryFinger;delete n.holdBodyPosture;
    const fields=['hand','primitive','subPrimitive','fingers','row','contactX','crossIntent','gestureGroupId','slideRelays','airAction'];
    for(const k of fields)n[k]=structuredClone(n.solverBaseline[k]);
    n.verified=false;n.source='solver_prefill';n.ambiguous=false;
  }
  h.wristAnchors={L:[],R:[]};
  const old=h.notes.map(keyOf);
  const rule=h.notes.map(n=>[n.hand,airborne(n)?(['air','airaction'].includes(n.kind)?'air_wave':'air_hold'):
    n.kind==='flick'?'flick':'join',n.hand==='BOTH'?'2323':'23']);
  report.perChart[key]={};
  for(const [name,rows] of Object.entries({H20:old,rule,linear:p.oof.linear[key],neural:p.oof.neural[key],infill:p.infill[key]})){
    let pairs=[];
    for(const [i,n] of gold.notes.entries())if(verified(n))pairs.push([rows[i],keyOf(n)]);
    if(name!=='infill'){
      samples[name].push(...pairs);
      report.perChart[key][name]=measure(pairs);
    }
    const {doc,relays}=name==='H20'?{doc:h,relays:0}:assemble(gold,rows,parsed,name==='infill');
    rec[name]={...score(parsed,timeline,doc),generatedRelays:relays};
    if(name==='infill'){
      for(const n of doc.notes)if(verified(n))assert.deepEqual(n,gold.notes[n.eventIndex]);
      doc.prefill={...doc.prefill,modelVersion:'v4_r1_infill_candidate',modelHash:report.checkpoint};
      doc.reviewOnly=true;
      save(key+'.candidate.json',doc);
    }
  }
  console.log(key,Object.entries(rec).map(([k,v])=>[k,v.score,v.errors]));
}
for(const k in samples)report.comparison[k]=measure(samples[k]);
for(const [k,v] of Object.entries(training.oof))for(const metric of ['hands','fingers','technique','edits','n'])
  assert.equal(report.comparison[k][metric],v[metric],k+' '+metric);
save('development.json',report);
const physical=r=>!r.errors&&!r.irWarp&&!r.overSpeed&&!r.rigErrs;
for(const key of stress){
  const {input,parsed}=await loadCatalog(key);
  assert.deepEqual(geometry(parsed),inputs.stress[key].x);
  const {doc,timeline}=await prefill(input);
  const {doc:proposed,relays}=assemble(doc,p.stress[key],parsed);
  const rec=report.stress[key]={...score(parsed,timeline,proposed),generatedRelays:relays};
  console.log('stress',key,rec.score,rec.errors,rec.overSpeed,rec.irWarp,rec.rigErrs);
}
const {neural,linear,rule,H20}=report.comparison;
report.gates={labels:matchTechnique(neural),beatsControls:[linear,rule,H20].every(b=>neural.macro>b.macro&&neural.edits<b.edits),
  validationPhysics:Object.values(report.full).every(r=>physical(r.neural)),
  stressPhysics:stress.every(k=>physical(report.stress[k])),
  infillPhysics:Object.values(report.full).every(r=>physical(r.infill))};
report.promotable=Object.values(report.gates).every(Boolean);
save('acceptance.json',report);
console.log(report.gates,'eligible',report.promotable);
