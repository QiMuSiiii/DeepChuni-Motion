// A paired offline evaluation, never a label writer. For held-out charts only
// the fresh solver baseline and chart geometry may reach the decoder.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {trainKeys,stress,dir as previous,geometry} from './prepare.mjs';
import {dir,teacher,read,sha,triple,inventory,protectedChart} from './hybrid-data.mjs';
import {propose,replay} from './hybrid-decode.mjs';
import {loadCatalog} from '../tools/labeler-server.mjs';
import {prefill} from '../labeler/core/prefill.mjs';

function measure(rows){
  const result={n:rows.length,hands:0,technique:0,fingers:0,edits:0,classes:{}};
  for(const [a,b] of rows){
    const same=a[0]===b[0],sub=a[1]===b[1],exact=same&&a[2]===b[2];
    result.hands+=+same;result.technique+=+sub;result.fingers+=+exact;result.edits+=+!(exact&&sub);
  }
  for(const op of ['join','press','sweep','palm','beat','flick','palm_flick']){
    let tp=0,p=0,n=0;
    for(const [a,b] of rows){
      p+=+(a[1]===op);n+=+(b[1]===op);tp+=+(a[1]===op&&b[1]===op);
    }
    result.classes[op]=[tp,p,n,2*tp/Math.max(1,n+p)];
  }
  result.macro=Object.values(result.classes).reduce((s,a)=>s+a[3],0)/7;
  return result;
}
const data=read(dir+'hybrid.json'),pred=read(dir+'predictions.json'),manifest=read(dir+'manifest.json');
const metrics=read(dir+'metrics.json'),before=inventory();
assert.equal(metrics.weights,sha(fs.readFileSync(dir+'hybrid.pt')));
assert.equal(metrics.data,manifest.sha256);
assert.equal(metrics.data,sha(fs.readFileSync(dir+'hybrid.json')));
assert.deepEqual(manifest.stress,stress);
assert.deepEqual(Object.keys(pred.stress).sort(),[...stress].sort());
const prior=read(previous+'predictions.json').oof;
const report={metrics,charts:{},summary:{},stress:{},folds:[]};
const cases={},byFold=Array.from({length:5},()=>[]);
function aggregate(samples){
  const manual=samples.filter(x=>!x[1][3]),keep=samples.filter(x=>x[1][3]);
  const out={all:measure(samples),manual:measure(manual),keep:measure(keep)};
  if(samples[0][2]!=null){
    out.keptCorrectly=keep.filter(x=>x[2]).length;
    out.editedCorrectly=manual.filter(x=>!x[2]).length;
    out.decisionErrors=samples.filter(x=>!x[2]!==!x[1][3]).length;
    out.intentErrors=keep.length-out.keptCorrectly+manual.filter(([a,b,c])=>c||a.join()!=b.slice(0,3).join()).length;
  }
  return out;
}
function out(key,r){console.log(key,r.score,r.ATTACK,r.MISS,r.errors,r.irWarp,r.rigErrs)}
for(const k of trainKeys){
  const {ctx,base}=await teacher(k),{x,y}=data.train[k];
  assert.deepEqual(geometry(ctx.parsed),x);
  const results=report.charts[k]={title:base.chart.title,measures:{},scores:{}};
  const {scores,measures}=results;
  scores.teacher=replay(ctx,ctx.doc);
  assert.equal(scores.teacher.score,manifest.sources[k].score);
  scores.original=replay(ctx,base);
  const rows={original:base.notes.map(triple),linear:prior.linear[k],old:prior.neural[k]};
  for(const name of ['oof','transfer']){
    const {doc,links}=propose(base,ctx.parsed,pred[name][k]);
    scores[name]={...replay(ctx,doc,true),links};
    out(k+' '+name,scores[name]);
    rows[name]=doc.notes.map(triple);
  }
  const folds=Array(y.length);
  for(const [id,l,r,f] of data.plan)if(k===id)folds.fill(f,l,r);
  for(const [name,v] of Object.entries(rows)){
    const samples=[];
    assert.equal(v.length,y.length);
    for(const [i,target] of y.entries())if(target){
      const sample=[v[i].slice(0,3),target,pred[name]?pred[name][k][i][3]>=.5:null];
      samples.push(sample);
      if(name==='oof')byFold[folds[i]].push(sample);
    }
    (cases[name]??=[]).push(...samples);
    measures[name]=aggregate(samples);
  }
}
for(const [name,samples] of Object.entries(cases))report.summary[name]=aggregate(samples);
report.folds=byFold.map(aggregate);
const save=()=>fs.writeFileSync(dir+'acceptance.json',JSON.stringify(report));
save();
for(const k of stress){
  const {input,parsed}=await loadCatalog(k);
  assert.deepEqual(geometry(parsed),data.stress[k].x);
  const ctx=await prefill(input,'full');
  assert(!protectedChart(ctx.doc.chart,before));
  const {doc,links}=propose(ctx.doc,parsed,pred.stress[k]);
  const row=report.stress[k]={title:doc.chart.title,links,
    original:replay(ctx,ctx.doc),hybrid:replay(ctx,doc,true)};
  out('stress '+k,row.hybrid);
  save();
}
const {oof,transfer,linear,original}=report.summary;
function gates({manual:m}){
  return {hands:m.hands/m.n>=.90,fingers:m.fingers/m.n>=.75,edits:m.edits/m.n<=.28,
    press:m.classes.press[3]>=.72,palm:m.classes.palm[3]>=.8,sweep:m.classes.sweep[3]>=.65};
}
report.gates={...gates(oof),transfer:Object.values(gates(transfer)).every(Boolean),
  controls:[linear,original].every(b=>oof.manual.edits<b.manual.edits&&oof.manual.macro>b.manual.macro),
  validationPhysics:trainKeys.every(k=>['oof','transfer'].every(m=>report.charts[k].scores[m].physical)),
  stressPhysics:stress.every(k=>report.stress[k].hybrid.physical)};
assert.deepEqual(inventory(),before);
report.protectedUnchanged=true;
report.promotable=Object.values(report.gates).every(Boolean);
save();
console.log(report.gates,'eligible',report.promotable);
