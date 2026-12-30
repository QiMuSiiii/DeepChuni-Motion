// Decode only a pristine 4401 Full prefill. Never import or merge an annotation.
import assert from 'node:assert/strict';
import {gestures,primitives,sides,airborne,validateLabelDocument} from '../labeler/core/schema.mjs';
import {normalizeAirHands,setHand,syncFirst} from '../labeler/core/note-edits.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {assessReplay} from '../labeler/scripts/export-clean-gold.mjs';

export function propose(base,parsed,rows){
  assert.equal(base.notes.length,rows.length);
  assert.equal(base.prefill.mode,'full');
  assert(!base.wristAnchors.L.length&&!base.wristAnchors.R.length);
  assert(base.notes.every(n=>n.verified===false&&n.source==='solver_prefill'&&!n.ambiguous));
  const doc=structuredClone(base),prev={};
  for(const [i,n] of doc.notes.entries()){
    const [hand,subPrimitive,digits,keep,confidence]=rows[i];
    assert(Number.isFinite(keep)&&keep>=0&&keep<=1&&Number.isFinite(confidence));
    if(keep>=.5){
      if(!airborne(n))prev[n.hand]=n;
      continue;
    }
    const primitive=primitives.find(k=>Object.hasOwn(gestures[k],subPrimitive));
    assert(primitive&&['L','R','BOTH'].includes(hand)&&/^[1-5]+$/.test(digits));
    if(hand==='BOTH')assert.equal(digits,'2323');
    const fingers=sides(hand).flatMap(h=>[...(hand==='BOTH'?'23':digits)].map(d=>h+d));
    const prior=n.hand;
    if(prior!==hand&&n.slideRelays.length){
      if([prior,hand].includes('BOTH'))n.slideRelays=[];
      else for(const seg of n.slideRelays)if(seg.hand!=='BOTH')setHand(seg,seg.hand==='L'?'R':'L');
    }
    Object.assign(n,{hand,subPrimitive,primitive,fingers,source:'model_prefill',gestureGroupId:null});
    syncFirst(n);
    if(airborne(n))continue;
    const p=prev[hand];
    if(subPrimitive==='sweep'){
      n.gestureGroupId=p?.subPrimitive==='sweep'&&p.gestureGroupId&&n.ms>p.ms&&n.ms-p.ms<=85?
        p.gestureGroupId:'proposal-'+i;
    }
    prev[hand]=n;
  }
  // Use exactly the same instantaneous AIR link policy as the editor.
  const links=normalizeAirHands(doc.notes,undefined,i=>{doc.notes[i].source='model_prefill'});
  validateLabelDocument(doc,parsed);
  return {doc,links};
}

export function replay(ctx,doc,previewProposals=false){
  const synth=createPoseSynth(ctx.pc,ctx.activeNotes,ctx.timeline,doc,'hybrid',{previewProposals});
  const {issues,drops,...metrics}=assessReplay(ctx.parsed,doc,synth);
  const hard=issues.filter(i=>i.severity==='error');
  const types={};
  for(const e of hard)types[e.code]=(types[e.code]??0)+1;
  const errors=hard.length;
  return {...metrics,errors,types,hard,warnings:issues.filter(i=>i.severity==='warn').length,
    drops,physical:!(errors+metrics.overSpeed+metrics.irWarp+metrics.rigErrs)};
}
