import {test} from 'node:test';
import assert from 'node:assert/strict';
import {partition,changes,batches,restoreDraft} from '../labeler/ui/site.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';

test('saved draft keeps explicit nulls and isolates nested edits, including undo and deletion',async()=>{
 const {doc,parsed}=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\ntap 192 1-4\n  air up\ntap 384 1-4'});
 const starts=[0,1600,3200];
 doc.notes.forEach(n=>Object.assign(n,{verified:true,source:'human_edited'}));
 const before=partition(doc,starts);
 const air=doc.notes.find(n=>n.airAction);
 air.airAction.peakCm=11;
 const after=partition(doc,starts);
 assert.equal(changes(before,after).length,1);
 assert.equal(changes(after,after).length,0);
 const copy=structuredClone(doc);
 copy.notes[0].gestureGroupId='proposal-1';
 doc.notes[0].gestureGroupId=null;
 restoreDraft(copy,[...partition(doc,starts).values()],parsed);
 assert.equal(copy.notes[0].gestureGroupId,null);
 assert(changes(after,new Map()).every(m=>m.notes.length===0));
 assert.deepEqual(batches(Array.from({length:33},()=>({notes:[]}))).map(b=>b.length),[32,1]);
});

test('overlapping fast FLICKs keep a joined grip through reversals on either side of the deck',async()=>{
 for(const hand of ['L','R'])for(const bpm of [170,190,215,250]){
  const keys=hand==='L'?['0-5','2-7']:['10-15','8-13'];
  const m=await prefill({chartText:'bpm 0 '+bpm+'\nbeat 0 4/4\n'+Array.from({length:6},(_,i)=>'flick '+(192+24*i)+' '+keys[i%2]).join('\n')});
  for(const sub of ['rub_protect','flick']){
   m.doc.notes.forEach(n=>Object.assign(n,{hand,fingers:[hand+'2',hand+'3'],source:'human_edited',verified:true,
     primitive:sub==='flick'?'SWEEP_BLADE':'LOCKED_RUB',subPrimitive:sub}));
   const synth=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,'hybrid');
   const events=createJudgment(m.pc,synth,m.doc).events;
   assert.equal(events.length,6);
   for(const e of events)assert.equal(e.tier,0,JSON.stringify({hand,bpm,sub,e}));
   for(let t=m.doc.notes[0].ms+9;t<m.doc.notes.at(-1).ms;t+=1000/120){
    const active=synth.evalPoseAt(t)[hand].fingers.filter(f=>f.pressed||f.holding);
    assert.equal(active.length,2);
   }
  }
 }
});
