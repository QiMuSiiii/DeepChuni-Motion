// Test the information lost between the editor and the compact output schema.
// No ground truth goes through the neural model. Oracle is a replay control.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {dir,read,inventory,triple,teacher} from './hybrid-data.mjs';
import {trainKeys} from './prepare.mjs';
import {propose,replay} from './hybrid-decode.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {readSensors} from '../labeler/core/arcade-sensors.mjs';
import {dt} from '../air-physics/air-sensor-refined.mjs';

const before=inventory(),ds=read(dir+'hybrid.json'),pred=read(dir+'predictions.json');
const audit={},csv=['chart,noteId,sec,kind,fold,source,target,original,foldDecision,foldResult,heldSongDecision,heldSongResult'];
function compare(ctx,doc,frames,proposals){
  const pose=createPoseSynth(ctx.pc,ctx.activeNotes,ctx.timeline,doc,'hybrid',{previewProposals:proposals});
  assert.equal(pose.count,frames.length);
  let x=0,z=0,intersection=0,union=0,ir=0,irEither=0;
  const bits=m=>{let n=0;for(;m;m&=m-1)n++;return n};
  for(const [i,row] of frames.entries()){
    const s=readSensors(pose.evalPoseAt(i*dt));
    for(const [h,j] of [['L',0],['R',5]]){
      const a=s[h];
      x+=Math.abs(+a.x.toFixed(4)-row[j]);z+=Math.abs(+a.z.toFixed(4)-row[j+1]);
      intersection+=bits(a.padMask&row[j+2]);union+=bits(a.padMask|row[j+2]);
      ir+=bits(a.irMask&row[j+3]);irEither+=bits(a.irMask|row[j+3]);
    }
  }
  return {hands:2*frames.length,x,z,intersection,union,ir,irEither};
}
for(const k of trainKeys){
  const {ctx,base}=await teacher(k),{y,x,frames}=ds.train[k];
  const {states}=read(dir+k+'.teacher.json');
  const folds=Array(y.length);
  for(const [id,l,r,f] of ds.plan)if(k===id)folds.fill(f,l,r);
  const ref=y.map(t=>t?[...t,1]:['L','join','23',1,0]);
  const oracle=propose(base,ctx.parsed,ref).doc;
  const rec=audit[k]={oracle:replay(ctx,oracle,true),motion:{},confusions:{}};
  // An ablation, not available at inference. Add back only the original
  // relay segmentation for the same hand/finger/technique decisions.
  const restored=structuredClone(oracle);
  let relayChanges=0;
  for(const [i,n] of restored.notes.entries()){
    const ref=ctx.doc.notes[i];
    if(n.hand!==ref.hand||JSON.stringify(n.slideRelays)===JSON.stringify(ref.slideRelays))continue;
    n.slideRelays=structuredClone(ref.slideRelays);
    relayChanges++;
  }
  rec.relayChanges=relayChanges;
  rec.withRelays=replay(ctx,restored,true);
  const posture=structuredClone(restored);
  for(const [i,n] of posture.notes.entries()){
    const hold=ctx.doc.notes[i].holdBodyPosture;
    if(hold!=null)n.holdBodyPosture=structuredClone(hold);
  }
  rec.withPosture=replay(ctx,posture,true);
  // Full editor payload under the model-preview route, no verified flag.
  const payload=structuredClone(ctx.doc);
  for(const n of payload.notes){
    if(n.source==='human_edited'||n.verified)n.source='model_prefill';
    n.verified=false;
  }
  rec.withPayload=replay(ctx,payload,true);
  const decoded={};
  for(const [name,doc] of Object.entries({teacher:ctx.doc,original:base,oracle,
      oof:propose(base,ctx.parsed,pred.oof[k]).doc,transfer:propose(base,ctx.parsed,pred.transfer[k]).doc})){
    const m=rec.motion[name]=compare(ctx,doc,frames,!['teacher','original'].includes(name));
    if(name==='teacher')assert(m.x===0&&m.z===0&&m.intersection===m.union&&m.ir===m.irEither);
    decoded[name]=doc.notes.map(triple);
    if(name==='transfer'||name==='oof'){
      const counts=rec.confusions[name]={};
      for(const [i,t] of y.entries())if(t&&!t[3]&&t[1]!==decoded[name][i][1]){
        const label=t[1]+' > '+decoded[name][i][1];
        counts[label]=(counts[label]??0)+1;
      }
    }
  }
  for(const [i,n] of x.entries()){
    const pair=m=>[pred[m][k][i][3]>=.5?'KEEP':'EDIT',decoded[m][i].join('/')];
    csv.push([k,n[0],(n[2]/1000).toFixed(3),n[6],folds[i],states[i],y[i]?.slice(0,3).join('/')??'',
      decoded.original[i].join('/'),...pair('oof'),...pair('transfer')].join(','));
  }
  console.log(k,'oracle / relay / posture / full',[rec.oracle,rec.withRelays,rec.withPosture,rec.withPayload].map(t=>[t.score,t.ATTACK,t.MISS,t.errors]));
}
assert.deepEqual(inventory(),before);
fs.writeFileSync(dir+'motion-audit.json',JSON.stringify(audit));
fs.writeFileSync(dir+'events.csv','\ufeff'+csv.join('\r\n')+'\r\n');
