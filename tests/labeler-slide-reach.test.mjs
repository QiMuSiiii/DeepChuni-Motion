import test from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {spanAt} from '../runtime/v2/group-planner.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';

async function expanding(hand){
 const flip=hand==='R';
 const lane=(l,r)=>flip?(15-r)+'-'+(15-l):l+'-'+r;
 const lines=['bpm 0 190','beat 0 4/4',
  'slide 96 '+lane(4,7)+' -> 144 '+lane(0,3)+' -> 240 '+lane(0,3)+' -> 816 '+lane(0,9)+' -> 912 '+lane(0,9)+' -> 1008 '+lane(0,3),
  'slide 96 '+lane(8,11)+' -> 144 '+lane(4,7)];
 for(let i=0;i<=6;i++)lines.push('tap '+(240+96*i)+' '+lane(4+i,7+i));
 lines.push('tap 912 '+lane(10,13),'slide 912 '+lane(10,13)+' -> 1008 '+lane(4,7));
 const model=await prefill({chartText:lines.join('\n')});
 for(const n of model.doc.notes){
  const grip=n.tick===96;
  Object.assign(n,{hand,primitive:grip?'PALM_JOIN':'INDEP_PRESS',subPrimitive:grip?'join':'press',
   fingers:grip?[hand+'2',hand+'3']:[hand+'1'],slideRelays:[],verified:!grip,source:grip?'solver_prefill':'human_edited'});
 }
 return model;
}

test('expanding ribbons anticipate mirrored thumb taps including a stacked secondary slide head',async()=>{
 for(const hand of ['L','R']){
  const m=await expanding(hand);
  const main=m.doc.notes.find(n=>n.kind==='slide'&&n.endTick===1008&&n.tick===96);
  for(const placement of [null,hand==='L' ? .75 : .25]){
   if(placement!==null)Object.assign(main,{slidePosition:placement,source:'human_edited',verified:true});
   const before=structuredClone(m.doc);
   for(const mode of ['hybrid','annotations_only']){
    const s=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
    const hits=createJudgment(m.pc,s,m.doc).events;
    assert.equal(hits.filter(e=>e.kind==='tap').length,8);
    for(const hit of hits.filter(e=>e.ms>=m.doc.notes[2].ms||placement!==null))
     assert.equal(hit.tier,0,JSON.stringify({hand,placement,mode,hit}));
    for(const n of m.doc.notes.filter(n=>n.kind==='tap')){
     const fingers=s.evalPoseAt(n.ms)[hand].fingers;
     const thumb=fingers[0];
     assert(thumb.pressed&&thumb.tip.x>=n.l&&thumb.tip.x<n.r+1);
     const [l,r]=spanAt(m.activeNotes[main.eventIndex],n.ms);
     const held=fingers.filter(f=>f.holding&&f.noteId===main.noteId);
     assert(held.some(f=>f.tip.x>=l&&f.tip.x<r),JSON.stringify({mode,hand,placement,ms:n.ms,l,r,grip:main.noteId,pads:fingers.map(f=>[f.id,f.pressed,f.holding,f.noteId,f.tip.x])}));
     if(placement!=null){
      const mean=held.reduce((sum,f)=>sum+f.tip.x,0)/held.length;
      assert(Math.abs(mean-(l+(r-l)*placement))<.07);
     }
    }
    assert(!diagnose(m.pc,m.activeNotes,m.doc,s).some(e=>e.ms>=m.doc.notes[2].ms&&e.code==='FINGER_SPAN_OVERFLOW'));
    assert.deepEqual(m.doc,before);
   }
  }
 }
});

test('a manually placed grip follows changing width and keeps its pads on the glass even at either edge',async()=>{
 const m=await prefill({chartText:'bpm 0 160\nbeat 0 4/4\nslide 96 0-3 -> 384 0-11 -> 576 10-15'});
 const n=m.doc.notes[0];
 for(const slidePosition of [0,.25,.5,.75,1]){
  Object.assign(n,{hand:'L',primitive:'PALM_JOIN',subPrimitive:'join',fingers:['L2','L3'],
   slidePosition,slideRelays:[],verified:true,source:'human_edited'});
  const s=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc);
  for(const ms of [500,1000,1575,1950]){
   const [l,r]=spanAt(m.activeNotes[0],ms);
   const held=s.evalPoseAt(ms).L.fingers.filter(f=>f.holding);
   assert.equal(held.length,2);
   assert(held.every(f=>f.tip.x>=l&&f.tip.x<r),JSON.stringify({slidePosition,ms,l,r}));
   const actual=held.reduce((sum,f)=>sum+f.tip.x,0)/held.length;
   assert(Math.abs(actual-(l+(r-l)*slidePosition))<.36);
  }
 }
});
